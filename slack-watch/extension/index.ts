/**
 * slack-watch extension (runs inside Pi): let a session watch Slack threads indefinitely.
 *
 * The agent starts a watch with slack_watch_thread. The Slack listener (../listener, a separate
 * systemd user service) saves the thread's replies to disk; this extension delivers each new reply to
 * the session as a "slack-thread-message" message, which the model reads as a user message. Watches
 * and delivered replies are saved in the session file, so a resumed session restarts its watches and
 * receives the replies posted while it was closed.
 *
 * While a watch is active, a system prompt section tells the model that only Rowan's own replies carry
 * his authority; everyone else is an external user.
 */
import { type FSWatcher, statSync, watch as watchDir } from "node:fs";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Text, hyperlink, truncateToWidth } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { borderBottom, borderLine, borderTop, plainLine } from "../../background/widget.ts";
import { withCompactToolRendering } from "../../compact-tools.ts";
import { getBotToken } from "../../slack-bot/token.ts";
import { type ThreadRef, WatchStore, slackTsNow, threadKey, tsAfter } from "../shared/contract.ts";
import { type SlackResponse, slackClient } from "../shared/slack-api.ts";
import {
	type DeliveredDetails,
	MESSAGE_TYPE,
	PROMPT_SECTION,
	type Watch,
	isOwnerMessage,
	messageContent,
	policySection,
	undelivered,
} from "./format.ts";
import { parseThreadLink } from "./thread-link.ts";

const WATCH_ENTRY = "slack-watch";
const WIDGET_ID = "slack-watch";
const TICK_MS = 5_000;
const COLLAPSED_LINES = 12;
const INSTALL_HINT = "run slack-watch/listener/install.sh in the pi-extensions checkout";

type WatchEntry =
	| ({ action: "start" } & Omit<Watch, "cursor">)
	| { action: "stop"; channel: string; threadTs: string; reason?: string };

interface WatchToolDetails {
	channel?: string;
	threadTs?: string;
	channelName?: string;
	permalink?: string;
}

const threadParameters = Type.Object({
	link: Type.Optional(Type.String({ description: "Slack link to the thread's parent message or to any reply in it" })),
	channel: Type.Optional(Type.String({ description: "Channel ID (C…, D… or G…), when no link is given" })),
	threadTs: Type.Optional(Type.String({ description: "Timestamp of the thread's parent message, when no link is given" })),
});

function threadFrom(params: { link?: string; channel?: string; threadTs?: string }): ThreadRef {
	if (params.link) {
		const ref = parseThreadLink(params.link);
		if (!ref) throw new Error(`Not a Slack message link: ${params.link}`);
		return ref;
	}
	if (params.channel && params.threadTs) return { channel: params.channel.toUpperCase(), threadTs: params.threadTs };
	throw new Error("Give a Slack message link, or both channel and threadTs.");
}

export default function slackWatchExtension(pi: ExtensionAPI) {
	pi = withCompactToolRendering(pi);
	const store = new WatchStore();
	const watches = new Map<string, Watch>();
	const fileSizes = new Map<string, number>();
	let session: { id: string; file?: string } | undefined;
	let ctxRef: ExtensionContext | undefined;
	let watcher: FSWatcher | undefined;
	let tick: NodeJS.Timeout | undefined;
	let debounce: NodeJS.Timeout | undefined;
	let lastProblem: string | undefined;

	function register(): void {
		if (!session) return;
		store.register({
			session: session.id,
			sessionFile: session.file,
			threads: [...watches.values()].map(({ channel, threadTs, since }) => ({ channel, threadTs, since })),
			updatedAt: new Date().toISOString(),
		});
	}

	function deliver(): void {
		for (const [key, watch] of watches) {
			let size: number;
			try {
				size = statSync(store.threadPath(watch)).size;
			} catch {
				continue;
			}
			if (fileSizes.get(key) === size) continue;
			fileSizes.set(key, size);
			for (const message of undelivered(store.readMessages(watch), watch.cursor)) {
				watch.cursor = message.ts;
				const details: DeliveredDetails = { ...message, owner: isOwnerMessage(message), channelName: watch.channelName };
				pi.sendMessage(
					{ customType: MESSAGE_TYPE, content: messageContent(message, watch), display: true, details },
					{ triggerTurn: true, deliverAs: "followUp" },
				);
			}
		}
	}

	function updateWidget(): void {
		const ui = ctxRef?.hasUI ? ctxRef.ui : undefined;
		if (!ui) return;
		const problem = watches.size ? store.listenerProblem() : undefined;
		lastProblem = problem;
		if (watches.size === 0) {
			ui.setWidget(WIDGET_ID, undefined, { placement: "belowEditor" });
			return;
		}
		const rows = [...watches.values()].map((watch) => ({
			text: plainLine(`${watch.channelName} · ${watch.label}`).replace(/\s+/g, " ").trim(),
			link: watch.permalink,
		}));
		if (ctxRef?.mode !== "tui") {
			ui.setWidget(
				WIDGET_ID,
				[`Slack: watching ${watches.size}`, ...rows.map((row) => `  ${row.text}${row.link ? ` ${row.link}` : ""}`), ...(problem ? [`  Warning: ${problem}; ${INSTALL_HINT}`] : [])],
				{ placement: "belowEditor" },
			);
			return;
		}
		ui.setWidget(
			WIDGET_ID,
			(_tui, theme) => ({
				invalidate() {},
				render(width: number) {
					const accent = (text: string) => theme.fg("accent", text);
					const lines = [borderTop("Slack", `watching ${watches.size}`, width, accent)];
					for (const row of rows) {
						const open = row.link ? ` ${theme.fg("dim", hyperlink("open ↗", row.link))}` : "";
						// Keep the link visible: shorten the label, not the link.
						const room = Math.max(8, width - 4 - (row.link ? 7 : 0));
						lines.push(borderLine(` ${truncateToWidth(row.text, room)}${open} `, width, accent));
					}
					if (problem) lines.push(borderLine(` ${theme.fg("warning", `⚠ ${problem}; ${INSTALL_HINT}`)} `, width, accent));
					lines.push(borderBottom(width, accent));
					return lines;
				},
			}),
			{ placement: "belowEditor" },
		);
	}

	function startDelivery(): void {
		if (watches.size === 0) {
			stopDelivery();
			return;
		}
		store.ensure();
		if (!watcher) {
			try {
				watcher = watchDir(store.threadsDir, () => {
					clearTimeout(debounce);
					debounce = setTimeout(deliver, 300);
				});
			} catch {
				// The interval below still delivers.
			}
		}
		if (!tick) {
			tick = setInterval(() => {
				deliver();
				if (store.listenerProblem() !== lastProblem) updateWidget();
			}, TICK_MS);
			tick.unref();
		}
		deliver();
	}

	function stopDelivery(): void {
		watcher?.close();
		watcher = undefined;
		clearInterval(tick);
		tick = undefined;
		clearTimeout(debounce);
	}

	function listenerNote(): string {
		const problem = store.listenerProblem();
		return problem ? `\nWarning: ${problem}, so replies are not being received. Ask Rowan to ${INSTALL_HINT}.` : "";
	}

	pi.registerTool({
		name: "slack_watch_thread",
		label: "Slack: Watch Thread",
		description:
			"Watch a Slack thread indefinitely. Each new reply arrives in this session as a message that starts with \"Slack reply from\"; replies posted while the session is closed arrive when it resumes. walle_rowanbot must be a member of the conversation.",
		promptSnippet: "Watch a Slack thread and receive its new replies as messages",
		promptGuidelines: [
			"Use slack_watch_thread when Rowan asks you to watch, monitor or follow a Slack thread; reply in it with slack_bot_send_message.",
		],
		parameters: threadParameters,
		async execute(_toolCallId, params, signal) {
			const ref = threadFrom(params);
			const key = threadKey(ref);
			if (watches.has(key)) {
				return { content: [{ type: "text" as const, text: `Already watching thread ${ref.threadTs} in ${watches.get(key)?.channelName}.${listenerNote()}` }], details: {} as WatchToolDetails };
			}
			const call = slackClient(await getBotToken(signal));
			let root: { user?: string; text?: string } | undefined;
			try {
				const replies = await call<SlackResponse & { messages?: Array<{ user?: string; text?: string; ts?: string }> }>(
					"conversations.replies",
					{ channel: ref.channel, ts: ref.threadTs, limit: 1, inclusive: true },
					signal,
				);
				root = replies.messages?.[0];
			} catch (error) {
				const code = (error as { code?: string }).code;
				if (code === "not_in_channel" || code === "channel_not_found") {
					throw new Error("walle_rowanbot cannot read this conversation. Ask Rowan to invite it (/invite @walle_rowanbot), then try again.");
				}
				throw error;
			}
			let channelName = ref.channel;
			try {
				const info = await call<SlackResponse & { channel?: { name?: string; is_im?: boolean; is_mpim?: boolean } }>(
					"conversations.info",
					{ channel: ref.channel },
					signal,
				);
				channelName = info.channel?.is_im ? "DM" : info.channel?.is_mpim ? "group DM" : info.channel?.name ? `#${info.channel.name}` : ref.channel;
			} catch {
				if (ref.channel.startsWith("D")) channelName = "DM";
			}
			let author = root?.user ?? "unknown";
			try {
				if (root?.user) {
					const user = await call<SlackResponse & { user?: { real_name?: string; name?: string } }>("users.info", { user: root.user }, signal);
					author = user.user?.real_name || user.user?.name || root.user;
				}
			} catch {
				// Keep the ID.
			}
			let permalink: string | undefined;
			try {
				permalink = (await call<SlackResponse & { permalink?: string }>("chat.getPermalink", { channel: ref.channel, message_ts: ref.threadTs }, signal)).permalink;
			} catch {
				// The widget shows no link.
			}
			const snippet = (root?.text ?? "").replace(/\s+/g, " ").trim();
			const label = `${author}: "${snippet.length > 60 ? `${snippet.slice(0, 59)}…` : snippet}"`;
			const since = slackTsNow();
			const watch: Watch = { ...ref, since, channelName, label, permalink, cursor: since };
			watches.set(key, watch);
			const entry: WatchEntry = { action: "start", channel: ref.channel, threadTs: ref.threadTs, since, channelName, label, permalink };
			pi.appendEntry(WATCH_ENTRY, entry);
			register();
			updateWidget();
			startDelivery();
			return {
				content: [
					{
						type: "text" as const,
						text:
							`Watching thread ${ref.threadTs} in ${channelName} (${label}). New replies will arrive as messages. ` +
							`Reply with slack_bot_send_message(channel="${ref.channel}", threadTs="${ref.threadTs}").${listenerNote()}`,
					},
				],
				details: { channel: ref.channel, threadTs: ref.threadTs, channelName, permalink } as WatchToolDetails,
			};
		},
	});

	pi.registerTool({
		name: "slack_unwatch_thread",
		label: "Slack: Stop Watching Thread",
		description: "Stop watching a Slack thread that slack_watch_thread is watching.",
		parameters: threadParameters,
		async execute(_toolCallId, params) {
			const ref = threadFrom(params);
			const watch = watches.get(threadKey(ref));
			if (!watch) return { content: [{ type: "text" as const, text: `This session is not watching thread ${ref.threadTs}.` }], details: {} };
			watches.delete(threadKey(ref));
			const entry: WatchEntry = { action: "stop", channel: ref.channel, threadTs: ref.threadTs };
			pi.appendEntry(WATCH_ENTRY, entry);
			register();
			updateWidget();
			startDelivery();
			return { content: [{ type: "text" as const, text: `Stopped watching thread ${ref.threadTs} in ${watch.channelName}.` }], details: {} };
		},
	});

	pi.registerMessageRenderer<DeliveredDetails>(MESSAGE_TYPE, (message, options, theme) => {
		const details = message.details;
		if (!details) return new Text(typeof message.content === "string" ? message.content : "", 0, 0);
		const who = details.owner ? `${details.userName} (owner)` : details.appId ? `${details.userName} (via an app)` : details.userName;
		const header = `  ${theme.fg("accent", "◆ Slack")} ${theme.fg("muted", `· ${who} · ${details.channelName}`)}`;
		const body = (details.text || "(no text)").split("\n");
		const shown = options.expanded ? body : body.slice(0, COLLAPSED_LINES);
		const lines = [header, ...shown.map((line) => `    ${line}`)];
		if (shown.length < body.length) lines.push(`    ${theme.fg("dim", `(+ ${body.length - shown.length} lines)`)}`);
		if (details.files.length) lines.push(`    ${theme.fg("dim", `Files: ${details.files.join(", ")}`)}`);
		if (details.permalink) lines.push(`    ${theme.fg("dim", hyperlink("open in Slack ↗", details.permalink))}`);
		return new Text(lines.join("\n"), 0, 0);
	});

	pi.on("before_agent_start", (event) => {
		const sections = event.systemPromptOptions.sections;
		if (watches.size) sections[PROMPT_SECTION] = policySection([...watches.values()]);
		else delete sections[PROMPT_SECTION];
	});

	pi.on("session_start", (event, ctx) => {
		ctxRef = ctx;
		watches.clear();
		fileSizes.clear();
		session = { id: ctx.sessionManager.getSessionId(), file: ctx.sessionManager.getSessionFile() };
		const delivered = new Map<string, string>();
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type === "custom" && entry.customType === WATCH_ENTRY) {
				const data = entry.data as WatchEntry;
				const key = threadKey(data);
				if (data.action === "start") watches.set(key, { ...data, cursor: data.since });
				else watches.delete(key);
			} else if (entry.type === "custom_message" && entry.customType === MESSAGE_TYPE) {
				const details = entry.details as DeliveredDetails | undefined;
				if (!details) continue;
				const key = threadKey(details);
				const known = delivered.get(key);
				if (!known || tsAfter(details.ts, known)) delivered.set(key, details.ts);
			}
		}
		if (event.reason === "fork") {
			// The original session keeps its watches; a fork starting with them would answer the same replies twice.
			for (const watch of watches.values()) {
				const entry: WatchEntry = { action: "stop", channel: watch.channel, threadTs: watch.threadTs, reason: "fork" };
				pi.appendEntry(WATCH_ENTRY, entry);
			}
			watches.clear();
		}
		for (const [key, watch] of watches) {
			const ts = delivered.get(key);
			if (ts && tsAfter(ts, watch.cursor)) watch.cursor = ts;
		}
		if (watches.size) register();
		updateWidget();
		startDelivery();
	});

	pi.on("session_shutdown", () => {
		// The registration stays, so the listener keeps saving replies for a later resume.
		stopDelivery();
		if (ctxRef?.hasUI) ctxRef.ui.setWidget(WIDGET_ID, undefined, { placement: "belowEditor" });
		ctxRef = undefined;
		session = undefined;
		watches.clear();
	});
}
