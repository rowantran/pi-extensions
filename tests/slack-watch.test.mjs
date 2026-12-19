import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import slackWatch from "../slack-watch.ts";
import { messageContent } from "../slack-watch/extension/format.ts";
import { parseThreadLink } from "../slack-watch/extension/thread-link.ts";
import { ListenerCore } from "../slack-watch/listener/core.ts";
import { WatchStore } from "../slack-watch/shared/contract.ts";

const OWNER = "U0AAUUHUFRQ";
const BOT = "U0BOT";
const THREAD = { channel: "C0CHAN", threadTs: "1797588750.066019" };

function tempStore(t) {
	const dir = mkdtempSync(join(tmpdir(), "slack-watch-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	return new WatchStore(dir);
}

function reply(ts, fields = {}) {
	return { type: "message", channel: THREAD.channel, thread_ts: THREAD.threadTs, ts, user: "U0OTHER", text: "hi", ...fields };
}

function savedReply(ts, fields = {}) {
	return {
		...THREAD, ts, user: "U0OTHER", userName: "Valerie", fromSelf: false, text: "hi", files: [],
		receivedAt: "2026-12-18T00:00:00.000Z", via: "socket", ...fields,
	};
}

test("a link to a reply names its thread; a link to a parent is the thread", () => {
	assert.deepEqual(
		parseThreadLink("https://x.slack.com/archives/C0CHAN/p1797589654133899?thread_ts=1797588750.066019&cid=C0CHAN"),
		THREAD,
	);
	assert.deepEqual(parseThreadLink("https://x.slack.com/archives/C0CHAN/p1797588750066019"), THREAD);
	assert.equal(parseThreadLink("not a link"), undefined);
});

test("only a reply Rowan typed is marked as the owner's", () => {
	const watch = { channelName: "#general" };
	const firstLine = (fields) => messageContent(savedReply("1797588800.000001", fields), watch).split("\n")[0];
	assert.match(firstLine({ user: OWNER, userName: "Rowan" }), /from Rowan \(owner\) in #general/);
	assert.match(firstLine({ user: OWNER, userName: "Rowan", appId: "A0MCP" }), /posted through an app, not the owner/);
	assert.doesNotMatch(firstLine({ user: OWNER, userName: "Rowan", appId: "A0MCP" }), /\(owner\)/);
	assert.match(firstLine({}), /from Valerie \(U0OTHER\) in/);
});

test("the listener saves each new reply in a watched thread once, whether pushed or caught up", async (t) => {
	const store = tempStore(t);
	store.register({ session: "s1", threads: [{ ...THREAD, since: "1797588800.000000" }], updatedAt: "" });
	const replies = [
		reply(THREAD.threadTs), // the parent
		reply("1797588790.000001"), // before the watch began
		reply("1797588900.000001", { text: "hey <@U0OTHER>" }),
		reply("1797588950.000001"),
	];
	const calls = [];
	const call = async (method, args) => {
		calls.push({ method, args });
		if (method === "users.info") return { ok: true, user: { real_name: "Valerie" } };
		if (method === "conversations.replies") return { ok: true, messages: replies.filter((m) => m.ts === m.thread_ts || Number(m.ts) > Number(args.oldest)) };
		throw new Error(`unexpected ${method}`);
	};
	let now = 1797588960_000;
	const core = new ListenerCore(store, call, { userId: BOT, workspaceUrl: "https://x.slack.com/" }, () => now);
	const watched = store.watchedThreads();

	assert.ok(await core.record(replies[2], watched, "socket"));
	assert.equal(await core.record({ ...replies[2], channel: "C0OTHER" }, watched, "socket"), undefined, "unwatched thread");
	const caught = await core.catchUp(watched);
	assert.deepEqual(caught.map((m) => m.ts), ["1797588950.000001"]);
	assert.equal(calls.find((c) => c.method === "conversations.replies").args.oldest, "1797588900.000001");

	const saved = store.readMessages(THREAD);
	assert.deepEqual(saved.map((m) => m.ts), ["1797588900.000001", "1797588950.000001"]);
	assert.equal(saved[0].text, "hey @Valerie");
	assert.equal(saved[0].permalink, "https://x.slack.com/archives/C0CHAN/p1797588900000001?thread_ts=1797588750.066019&cid=C0CHAN");
	// A reply posted after the connection opened and caught up 10 s later may still be on its way.
	assert.equal(core.missedByConnection(caught, 1797588940_000), false, "within the push grace period");
	// Found over a minute later, the connection should have pushed it.
	now = 1797589020_000;
	assert.equal(core.missedByConnection(caught, 1797588940_000), true);
	assert.equal(core.missedByConnection(caught, 1797588960_000), false, "posted before the connection opened");
});

function loadExtension(t, store, entries = []) {
	process.env.PI_SLACK_WATCH_DIR = store.dir;
	t.after(() => delete process.env.PI_SLACK_WATCH_DIR);
	const handlers = new Map();
	const sent = [];
	const appended = [];
	const pi = {
		registerTool() {},
		registerMessageRenderer() {},
		on: (type, handler) => handlers.set(type, handler),
		appendEntry: (customType, data) => appended.push({ customType, data }),
		sendMessage: (message, options) => sent.push({ message, options }),
	};
	slackWatch(pi);
	const manager = SessionManager.inMemory();
	for (const [kind, type, data] of entries) {
		if (kind === "custom") manager.appendCustomEntry(type, data);
		else manager.appendCustomMessageEntry(type, "", true, data);
	}
	const ctx = { sessionManager: manager, hasUI: false, mode: "print" };
	const start = (reason = "resume") => handlers.get("session_start")({ type: "session_start", reason }, ctx);
	t.after(() => handlers.get("session_shutdown")?.({ type: "session_shutdown" }, ctx));
	return { handlers, sent, appended, start, manager };
}

test("a resumed session restarts its watches and delivers only replies it has not seen", (t) => {
	const store = tempStore(t);
	store.appendMessages([
		savedReply("1797588900.000001"), // delivered before the session closed
		savedReply("1797588950.000001", { user: BOT, fromSelf: true }), // the agent's own reply
		savedReply("1797589000.000001", { user: OWNER, userName: "Rowan" }), // posted while closed
	]);
	const start = { action: "start", ...THREAD, since: "1797588800.000000", channelName: "#general", label: "Leo: \"hi\"" };
	const h = loadExtension(t, store, [
		["custom", "slack-watch", start],
		["message", "slack-thread-message", savedReply("1797588900.000001")],
	]);
	h.start();

	assert.equal(h.sent.length, 1);
	assert.match(h.sent[0].message.content, /^Slack reply from Rowan \(owner\)/);
	assert.deepEqual(h.sent[0].options, { triggerTurn: true, deliverAs: "followUp" });
	assert.deepEqual([...store.watchedThreads().keys()], [`${THREAD.channel}-${THREAD.threadTs}`], "the listener sees the watch");

	const event = { systemPromptOptions: { sections: {} } };
	h.handlers.get("before_agent_start")(event);
	assert.match(event.systemPromptOptions.sections.slack_thread_watch, /Rowan \(Slack user U0AAUUHUFRQ\) is the owner/);
});

test("a fork does not inherit its parent's watches", (t) => {
	const store = tempStore(t);
	store.appendMessages([savedReply("1797589000.000001")]);
	const start = { action: "start", ...THREAD, since: "1797588800.000000", channelName: "#general", label: "x" };
	const h = loadExtension(t, store, [["custom", "slack-watch", start]]);
	h.start("fork");

	assert.equal(h.sent.length, 0);
	assert.deepEqual(h.appended.map((e) => e.data.action), ["stop"]);
	const event = { systemPromptOptions: { sections: { slack_thread_watch: "stale" } } };
	h.handlers.get("before_agent_start")(event);
	assert.equal(event.systemPromptOptions.sections.slack_thread_watch, undefined);
});
