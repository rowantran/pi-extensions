/**
 * Files shared by the Slack listener (one systemd service per devbox) and the
 * slack-watch extension (one per Pi session). Only the listener talks to Slack;
 * sessions read what it saved.
 *
 *   <dir>/watches/<session id>.json   threads a session watches (written by the extension)
 *   <dir>/threads/<channel>-<ts>.jsonl replies in a watched thread, one JSON line each (written by the listener)
 *   <dir>/listener.json               the listener's last "alive" time (written by the listener)
 */
import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Rowan's Slack user ID. Only replies this user types count as the owner's. */
export const OWNER_USER_ID = process.env.PI_SLACK_OWNER_ID || "U0AAUUHUFRQ";

export function stateDir(): string {
	return process.env.PI_SLACK_WATCH_DIR || join(homedir(), ".local/share/pi-slack-watch");
}

export interface ThreadRef {
	channel: string;
	/** Timestamp of the thread's parent message. */
	threadTs: string;
}

export interface WatchedThread extends ThreadRef {
	/** Replies at or before this Slack timestamp are not delivered. */
	since: string;
}

export interface Registration {
	session: string;
	sessionFile?: string;
	threads: WatchedThread[];
	updatedAt: string;
}

/** One reply in a watched thread, as the listener saved it. */
export interface ThreadMessage extends ThreadRef {
	ts: string;
	user?: string;
	userName: string;
	/** Set when an app posted the message, including apps that post as a person (for example the Slack MCP). */
	appId?: string;
	botId?: string;
	/** Posted by the listener's own bot (the agents' replies). */
	fromSelf: boolean;
	/** Text with user mentions resolved to @Name. */
	text: string;
	files: string[];
	permalink?: string;
	receivedAt: string;
	via: "socket" | "catch-up";
}

export interface Heartbeat {
	pid: number;
	/** Epoch milliseconds of the listener's last loop. */
	alive: number;
	connected: boolean;
	lastEventAt?: number;
	lastCatchUpAt?: number;
	error?: string;
}

/** Heartbeats older than this mean the listener is not running. */
export const HEARTBEAT_STALE_MS = 3 * 60_000;

export function threadKey(ref: ThreadRef): string {
	return `${ref.channel}-${ref.threadTs}`;
}

export function slackTsNow(now = Date.now()): string {
	return (now / 1000).toFixed(6);
}

export function tsAfter(a: string, b: string): boolean {
	return Number(a) > Number(b);
}

/**
 * Read a thread from a Slack message link
 * (https://x.slack.com/archives/C123/p1797589654133899?thread_ts=1797588750.066019&cid=C123).
 * A link to a reply names the thread through thread_ts; a link to a parent is the thread.
 */
export function parseThreadLink(link: string): ThreadRef | undefined {
	let url: URL;
	try {
		url = new URL(link.trim());
	} catch {
		return undefined;
	}
	const match = /\/archives\/([CDG][A-Z0-9]+)\/p(\d{10})(\d{6})\b/.exec(url.pathname);
	if (!match) return undefined;
	const threadTs = url.searchParams.get("thread_ts");
	return { channel: match[1], threadTs: threadTs && /^\d+\.\d+$/.test(threadTs) ? threadTs : `${match[2]}.${match[3]}` };
}

/** True only for a message Rowan typed: a message an app posted with Rowan's account does not count. */
export function isOwnerMessage(message: Pick<ThreadMessage, "user" | "appId" | "botId">, owner = OWNER_USER_ID): boolean {
	return message.user === owner && !message.appId && !message.botId;
}

function writeJsonAtomic(path: string, value: unknown): void {
	const temporary = `${path}.${process.pid}.tmp`;
	writeFileSync(temporary, `${JSON.stringify(value)}\n`, { mode: 0o600 });
	renameSync(temporary, path);
}

function readJson<T>(path: string): T | undefined {
	try {
		return JSON.parse(readFileSync(path, "utf8")) as T;
	} catch {
		return undefined;
	}
}

export class WatchStore {
	readonly dir: string;

	constructor(dir = stateDir()) {
		this.dir = dir;
	}

	get watchesDir(): string {
		return join(this.dir, "watches");
	}

	get threadsDir(): string {
		return join(this.dir, "threads");
	}

	get heartbeatPath(): string {
		return join(this.dir, "listener.json");
	}

	ensure(): void {
		mkdirSync(this.watchesDir, { recursive: true, mode: 0o700 });
		mkdirSync(this.threadsDir, { recursive: true, mode: 0o700 });
	}

	threadPath(ref: ThreadRef): string {
		return join(this.threadsDir, `${threadKey(ref)}.jsonl`);
	}

	/** Save the threads one session watches; no threads removes the session's file. */
	register(registration: Registration): void {
		this.ensure();
		const path = join(this.watchesDir, `${registration.session.replace(/[^\w.-]/g, "_")}.json`);
		if (registration.threads.length === 0) rmSync(path, { force: true });
		else writeJsonAtomic(path, registration);
	}

	/** Every watched thread across sessions, with the earliest `since` any session asked for. */
	watchedThreads(): Map<string, WatchedThread> {
		const threads = new Map<string, WatchedThread>();
		let names: string[] = [];
		try {
			names = readdirSync(this.watchesDir).filter((name) => name.endsWith(".json"));
		} catch {
			return threads;
		}
		for (const name of names) {
			const registration = readJson<Registration>(join(this.watchesDir, name));
			for (const thread of registration?.threads ?? []) {
				const key = threadKey(thread);
				const known = threads.get(key);
				if (!known || tsAfter(known.since, thread.since)) threads.set(key, { ...thread });
			}
		}
		return threads;
	}

	appendMessages(messages: readonly ThreadMessage[]): void {
		if (messages.length === 0) return;
		this.ensure();
		for (const message of messages) {
			// One write per line: O_APPEND keeps concurrent lines whole.
			appendFileSync(this.threadPath(message), `${JSON.stringify(message)}\n`, { mode: 0o600 });
		}
	}

	/** Saved replies in a thread; a torn final line (a write in progress) is skipped. */
	readMessages(ref: ThreadRef): ThreadMessage[] {
		let text: string;
		try {
			text = readFileSync(this.threadPath(ref), "utf8");
		} catch {
			return [];
		}
		const messages: ThreadMessage[] = [];
		for (const line of text.split("\n")) {
			if (!line) continue;
			try {
				messages.push(JSON.parse(line) as ThreadMessage);
			} catch {
				// Torn or corrupt line.
			}
		}
		return messages;
	}

	writeHeartbeat(heartbeat: Heartbeat): void {
		mkdirSync(this.dir, { recursive: true, mode: 0o700 });
		writeJsonAtomic(this.heartbeatPath, heartbeat);
	}

	readHeartbeat(): Heartbeat | undefined {
		return readJson<Heartbeat>(this.heartbeatPath);
	}

	/** Undefined while the listener looks healthy; otherwise why it does not. */
	listenerProblem(now = Date.now()): string | undefined {
		const heartbeat = this.readHeartbeat();
		if (!heartbeat) return "the Slack listener has never run on this devbox";
		if (now - heartbeat.alive > HEARTBEAT_STALE_MS) return "the Slack listener is not running";
		if (!heartbeat.connected) return `the Slack listener is not connected${heartbeat.error ? ` (${heartbeat.error})` : ""}`;
		return undefined;
	}
}
