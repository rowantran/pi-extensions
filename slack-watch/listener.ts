#!/usr/bin/env node
/**
 * The Slack listener: the one process on a devbox that reads Slack for watched threads.
 *
 * - Socket Mode pushes every message in conversations the bot is in. Replies in a watched thread are
 *   appended to that thread's file (store.ts); everything else is dropped.
 * - At start, after every reconnect, when a session adds a watch, and every CATCH_UP_MS, it asks Slack
 *   for each watched thread's replies since the last one saved. A crash or a missed push costs minutes,
 *   not messages.
 * - If a catch-up finds a reply the open connection should have delivered, the connection has gone
 *   quiet without closing; the listener opens a new one.
 * - Every HEARTBEAT_MS it records that it is alive, so sessions can warn when it is not.
 *
 * It never calls a model and never posts to Slack. Run it as a systemd user service (install-listener.sh).
 */
import { watch } from "node:fs";
import { getAppToken, getBotToken } from "../slack-bot/token.ts";
import { type SlackCall, SlackApiError, type SlackResponse, slackClient } from "./slack-api.ts";
import { type ThreadMessage, type ThreadRef, type WatchedThread, WatchStore, threadKey, tsAfter } from "./store.ts";

const CATCH_UP_MS = 2 * 60_000;
const HEARTBEAT_MS = 30_000;
/** A reply this much older than the catch-up that found it should have come through the socket. */
const PUSH_GRACE_MS = 60_000;
const KEPT_SUBTYPES = new Set([undefined, "file_share", "thread_broadcast"]);

export interface SlackMessageEvent {
	type?: string;
	subtype?: string;
	channel?: string;
	ts?: string;
	thread_ts?: string;
	user?: string;
	app_id?: string;
	bot_id?: string;
	text?: string;
	files?: Array<{ name?: string }>;
}

export interface Identity {
	userId: string;
	botId?: string;
	/** Workspace URL from auth.test, such as https://example.slack.com/ */
	workspaceUrl?: string;
}

export function permalinkFor(workspaceUrl: string | undefined, channel: string, ts: string, threadTs: string): string | undefined {
	if (!workspaceUrl) return undefined;
	const base = workspaceUrl.replace(/\/+$/, "");
	return `${base}/archives/${channel}/p${ts.replace(".", "")}?thread_ts=${threadTs}&cid=${channel}`;
}

/** Slack logic without the network loop: decides what to save and saves it once. */
export class ListenerCore {
	private readonly seen = new Map<string, Set<string>>();
	private readonly names = new Map<string, string>();

	readonly store: WatchStore;
	private readonly call: SlackCall;
	private readonly self: Identity;
	private readonly now: () => number;

	constructor(store: WatchStore, call: SlackCall, self: Identity, now: () => number = Date.now) {
		this.store = store;
		this.call = call;
		this.self = self;
		this.now = now;
	}

	private seenIn(ref: ThreadRef): Set<string> {
		const key = threadKey(ref);
		let seen = this.seen.get(key);
		if (!seen) {
			seen = new Set(this.store.readMessages(ref).map((message) => message.ts));
			this.seen.set(key, seen);
		}
		return seen;
	}

	/** The newest reply saved for a thread, or the thread's `since` when none is. */
	cursor(thread: WatchedThread): string {
		let cursor = thread.since;
		for (const ts of this.seenIn(thread)) if (tsAfter(ts, cursor)) cursor = ts;
		return cursor;
	}

	private async nameOf(user: string | undefined): Promise<string> {
		if (!user) return "unknown";
		const known = this.names.get(user);
		if (known) return known;
		let name = user;
		try {
			const result = await this.call<SlackResponse & { user?: { real_name?: string; name?: string; profile?: { display_name?: string } } }>(
				"users.info",
				{ user },
			);
			name = result.user?.real_name || result.user?.profile?.display_name || result.user?.name || user;
		} catch {
			// Keep the ID; retry next time.
			return user;
		}
		this.names.set(user, name);
		return name;
	}

	private async resolveMentions(text: string): Promise<string> {
		const ids = [...new Set([...text.matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)].map((match) => match[1]))];
		const names = new Map<string, string>();
		for (const id of ids) names.set(id, await this.nameOf(id));
		return text.replace(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g, (_whole, id: string) => `@${names.get(id) ?? id}`);
	}

	/**
	 * Save one Slack message if it is a new reply in a watched thread, after the thread's `since`.
	 * Returns the saved line, or undefined when the message is not kept.
	 */
	async record(
		event: SlackMessageEvent,
		watched: Map<string, WatchedThread>,
		via: ThreadMessage["via"],
	): Promise<ThreadMessage | undefined> {
		const { channel, ts, thread_ts: threadTs } = event;
		if (!channel || !ts || !threadTs || ts === threadTs || !KEPT_SUBTYPES.has(event.subtype)) return undefined;
		const thread = watched.get(threadKey({ channel, threadTs }));
		if (!thread || !tsAfter(ts, thread.since)) return undefined;
		const seen = this.seenIn(thread);
		if (seen.has(ts)) return undefined;
		seen.add(ts);
		const message: ThreadMessage = {
			channel,
			threadTs,
			ts,
			user: event.user,
			userName: await this.nameOf(event.user),
			appId: event.app_id,
			botId: event.bot_id,
			fromSelf: event.user === this.self.userId || (!!event.bot_id && event.bot_id === this.self.botId),
			text: await this.resolveMentions(event.text ?? ""),
			files: (event.files ?? []).map((file) => file.name ?? "file"),
			permalink: permalinkFor(this.self.workspaceUrl, channel, ts, threadTs),
			receivedAt: new Date(this.now()).toISOString(),
			via,
		};
		this.store.appendMessages([message]);
		return message;
	}

	/**
	 * Ask Slack for each watched thread's replies after its cursor and save the new ones.
	 * Returns the replies it saved.
	 */
	async catchUp(watched = this.store.watchedThreads(), log: (line: string) => void = () => {}): Promise<ThreadMessage[]> {
		const saved: ThreadMessage[] = [];
		for (const thread of watched.values()) {
			let cursor = "";
			const oldest = this.cursor(thread);
			try {
				do {
					const page = await this.call<SlackResponse & { messages?: SlackMessageEvent[] }>("conversations.replies", {
						channel: thread.channel,
						ts: thread.threadTs,
						oldest,
						limit: 200,
						cursor: cursor || undefined,
					});
					for (const message of page.messages ?? []) {
						const kept = await this.record({ ...message, channel: thread.channel }, watched, "catch-up");
						if (kept) saved.push(kept);
					}
					cursor = page.response_metadata?.next_cursor ?? "";
				} while (cursor);
			} catch (error) {
				// One thread's failure (for example the bot was removed) must not stop the others.
				log(`catch-up ${threadKey(thread)} failed: ${error instanceof Error ? error.message : String(error)}`);
				if (error instanceof SlackApiError && error.code === "ratelimited") break;
			}
		}
		return saved;
	}

	/** True when a catch-up found a reply that an open, healthy connection should already have pushed. */
	missedByConnection(saved: readonly ThreadMessage[], connectedAt: number | undefined): boolean {
		if (connectedAt === undefined) return false;
		const now = this.now();
		return saved.some((message) => {
			const postedAt = Number(message.ts) * 1000;
			return postedAt > connectedAt && now - postedAt > PUSH_GRACE_MS;
		});
	}
}

interface SocketEnvelope {
	type?: string;
	envelope_id?: string;
	reason?: string;
	payload?: { event?: SlackMessageEvent & { type?: string } };
}

async function main(): Promise<void> {
	const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
	const store = new WatchStore();
	store.ensure();
	const call = slackClient(await getBotToken());
	const appCall = slackClient(await getAppToken());
	const auth = await call<SlackResponse & { user_id: string; bot_id?: string; url?: string; user?: string }>("auth.test");
	const core = new ListenerCore(store, call, { userId: auth.user_id, botId: auth.bot_id, workspaceUrl: auth.url });
	log(`listening as ${auth.user ?? auth.user_id}; state in ${store.dir}`);

	let socket: WebSocket | undefined;
	/** The newest connection attempt, which becomes `socket` once Slack says hello. */
	let attempt: WebSocket | undefined;
	let connected = false;
	let connectedAt: number | undefined;
	let lastEventAt: number | undefined;
	let lastCatchUpAt: number | undefined;
	let lastError: string | undefined;
	let reconnectDelay = 1_000;
	let reconnectTimer: NodeJS.Timeout | undefined;
	let catchingUp: Promise<void> | undefined;
	let catchUpAgain = false;

	const heartbeat = () =>
		store.writeHeartbeat({ pid: process.pid, alive: Date.now(), connected, lastEventAt, lastCatchUpAt, error: lastError });

	const catchUp = (): Promise<void> => {
		if (catchingUp) {
			catchUpAgain = true;
			return catchingUp;
		}
		catchingUp = (async () => {
			do {
				catchUpAgain = false;
				const saved = await core.catchUp(store.watchedThreads(), log);
				lastCatchUpAt = Date.now();
				if (saved.length) log(`catch-up saved ${saved.length} repl${saved.length === 1 ? "y" : "ies"}`);
				if (core.missedByConnection(saved, connected ? connectedAt : undefined)) {
					log("the connection missed replies; reconnecting");
					connect();
				}
			} while (catchUpAgain);
		})()
			.catch((error) => log(`catch-up failed: ${error instanceof Error ? error.message : String(error)}`))
			.finally(() => {
				catchingUp = undefined;
				heartbeat();
			});
		return catchingUp;
	};

	const scheduleReconnect = () => {
		if (reconnectTimer) return;
		reconnectTimer = setTimeout(() => {
			reconnectTimer = undefined;
			connect();
		}, reconnectDelay);
		reconnectDelay = Math.min(reconnectDelay * 2, 60_000);
	};

	function connect(): void {
		void (async () => {
			let url: string;
			try {
				url = (await appCall<SlackResponse & { url: string }>("apps.connections.open")).url;
			} catch (error) {
				lastError = error instanceof Error ? error.message : String(error);
				log(`apps.connections.open failed: ${lastError}`);
				connected = false;
				heartbeat();
				scheduleReconnect();
				return;
			}
			const next = new WebSocket(url);
			attempt = next;
			next.addEventListener("message", (raw) => {
				let envelope: SocketEnvelope;
				try {
					envelope = JSON.parse(String(raw.data)) as SocketEnvelope;
				} catch {
					return;
				}
				// Acknowledge first so Slack does not resend while the event is handled.
				if (envelope.envelope_id) next.send(JSON.stringify({ envelope_id: envelope.envelope_id }));
				if (envelope.type === "hello") {
					// The new connection is live: retire the old one and fill any gap.
					const previous = socket;
					socket = next;
					previous?.close();
					connected = true;
					connectedAt = Date.now();
					lastError = undefined;
					reconnectDelay = 1_000;
					log("connected");
					heartbeat();
					void catchUp();
				} else if (envelope.type === "disconnect") {
					log(`Slack asked to reconnect (${envelope.reason ?? "no reason"})`);
					connect();
				} else if (envelope.type === "events_api") {
					const event = envelope.payload?.event;
					if (event?.type !== "message") return;
					lastEventAt = Date.now();
					core.record(event, store.watchedThreads(), "socket").catch((error) =>
						log(`event failed: ${error instanceof Error ? error.message : String(error)}`),
					);
				}
			});
			next.addEventListener("close", () => {
				if (socket === next) {
					socket = undefined;
					connected = false;
					log("connection closed");
					heartbeat();
					scheduleReconnect();
				} else if (next === attempt && !socket) {
					// The newest attempt failed before hello and no other connection is open.
					scheduleReconnect();
				}
				// Otherwise this was a retired connection, or a failed attempt while an older one still works.
			});
			next.addEventListener("error", () => {
				lastError = "WebSocket error";
				if (socket !== next) next.close();
			});
		})();
	}

	// A session that adds a watch triggers a catch-up, so replies posted before the
	// listener read the new watch still arrive within seconds.
	let watchTimer: NodeJS.Timeout | undefined;
	watch(store.watchesDir, () => {
		clearTimeout(watchTimer);
		watchTimer = setTimeout(() => void catchUp(), 500);
	});

	setInterval(() => void catchUp(), CATCH_UP_MS);
	setInterval(heartbeat, HEARTBEAT_MS);
	heartbeat();
	connect();
	await catchUp();
}

if (import.meta.main) {
	main().catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});
}
