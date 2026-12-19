/**
 * The listener's Slack logic, without the network loop (main.ts): decides which Slack messages are
 * replies in watched threads, saves each one once, and catches up threads from Slack's history.
 */
import { type SlackCall, SlackApiError, type SlackResponse } from "../shared/slack-api.ts";
import { type ThreadMessage, type ThreadRef, type WatchedThread, WatchStore, threadKey, tsAfter } from "../shared/contract.ts";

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

