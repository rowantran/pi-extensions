#!/usr/bin/env node
/**
 * The Slack listener (runs on its own, not in Pi): the one process on a devbox that reads Slack for
 * watched threads. This file is the network loop; core.ts decides what to save.
 *
 * - Socket Mode pushes every message in conversations the bot is in. Replies in a watched thread are
 *   appended to that thread's file (../shared/contract.ts); everything else is dropped.
 * - At start, after every reconnect, when a session adds a watch, and every CATCH_UP_MS, it asks Slack
 *   for each watched thread's replies since the last one saved. A crash or a missed push costs minutes,
 *   not messages.
 * - If a catch-up finds a reply the open connection should have delivered, the connection has gone
 *   quiet without closing; the listener opens a new one.
 * - Every HEARTBEAT_MS it records that it is alive, so sessions can warn when it is not.
 *
 * It never calls a model and never posts to Slack. Run it as a systemd user service (install.sh).
 */
import { watch } from "node:fs";
import { getAppToken, getBotToken } from "../../slack-bot/token.ts";
import { WatchStore } from "../shared/contract.ts";
import { type SlackResponse, slackClient } from "../shared/slack-api.ts";
import { ListenerCore, type SlackMessageEvent } from "./core.ts";

const CATCH_UP_MS = 2 * 60_000;
const HEARTBEAT_MS = 30_000;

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

main().catch((error) => {
	console.error(error instanceof Error ? error.message : error);
	process.exit(1);
});
