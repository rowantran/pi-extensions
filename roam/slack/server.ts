// The Slack bot on the server: it posts as walle_rowanbot, keeps which session watches which thread, and gives each new
// reply to its session. Watching is here, not on the session's worker, because an idle session has no worker.
//
// The Slack listener (`slack-watch/listener`, one systemd service for the CLI and Roam) is the only reader of Slack: a
// watch is registered in its folder, and it saves the thread's replies there.

import { statSync } from "node:fs";
import {
	arr,
	contribute,
	type Ctx,
	defineFacet,
	invalid,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	reportError,
	SessionId,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { listJoinedChannels, sendMessage } from "../../slack-bot/api.ts";
import { getBotToken } from "../../slack-bot/token.ts";
import { messageContent, undelivered } from "../../slack-watch/extension/format.ts";
import { slackTsNow, threadKey, WatchStore } from "../../slack-watch/shared/contract.ts";
import { describeThread } from "../../slack-watch/shared/describe-thread.ts";
import { slackClient } from "../../slack-watch/shared/slack-api.ts";
import { serveSlackAccount } from "./account.ts";
import { SlackBot, Watch } from "./contract.ts";
import { slackPlugin } from "./plugin.ts";

const POLL_MS = 2_000;
/** How long a session that refused a reply is left alone. */
const RETRY_MS = 60_000;

const Watches = slackPlugin.table("watches", {
	version: 1,
	columns: {
		session: SessionId,
		channel: str(),
		threadTs: str(),
		since: str(),
		/** The newest reply given to the session. */
		cursor: str(),
		channelName: str(),
		label: str(),
		permalink: str(),
	},
	key: ["session", "channel", "threadTs"],
});

/** Every row. */
const EVERY = query(Watches).orderBy((row) => row.session, "asc");

const Key = { session: SessionId, channel: str(), threadTs: str() };

/** Every session's watches. Server code of this plugin only: it checks no caller. */
const SlackWatches = slackPlugin.local("watching", {
	version: 1,
	params: {},
	members: {
		watches: arr(Watch),
		problem: union([str(), nul()]),
		add: method(Watch),
		remove: method(obj(Key)),
	},
});

export default defineFacet((host) => {
	serveSlackAccount(host);
	host.serve(SlackWatches, (_params, self) => {
		const store = new WatchStore();
		const table = self.table(Watches);
		const runtime = self.registry(ServerRuntime);
		const watches = self.writable<Watch[]>([]);
		const problem = self.writable<string | null>(null);
		const sizes = new Map<string, number>();
		const retryAt = new Map<string, number>();
		const keyOf = (watch: Pick<Watch, "session" | "channel" | "threadTs">) => `${watch.session} ${threadKey(watch)}`;

		/** Tells the listener what `session` watches; no threads removes its registration. */
		const register = (session: SessionId) =>
			store.register({
				session: `roam-${session}`,
				threads: watches.value
					.filter((watch) => watch.session === session)
					.map(({ channel, threadTs, since }) => ({ channel, threadTs, since })),
				updatedAt: new Date().toISOString(),
			});
		const put = async (watch: Watch, ctx: Ctx<PiRoamPrincipal>) => {
			await self.tx(async (tx) => {
				tx.put(table, watch);
			}, ctx);
			watches.set([...watches.value.filter((other) => keyOf(other) !== keyOf(watch)), watch]);
		};

		/** Gives `watch`'s session the replies it hasn't had, oldest first; the cursor follows each one placed. */
		const deliver = async (watch: Watch, ctx: Ctx<PiRoamPrincipal>) => {
			const key = keyOf(watch);
			if ((retryAt.get(key) ?? 0) > Date.now()) return;
			let size: number;
			try {
				size = statSync(store.threadPath(watch)).size;
			} catch {
				return; // No reply yet.
			}
			if (sizes.get(key) === size) return;
			try {
				let now = watch;
				for (const message of undelivered(store.readMessages(watch), watch.cursor)) {
					if (!watches.value.some((other) => keyOf(other) === key)) return;
					await runtime.value.host.root(
						async (root) =>
							(await root.get(SessionControl, { session: watch.session })).send(
								{
									text: messageContent(message, watch),
									author: { kind: "plugin", plugin: slackPlugin.name, name: "Slack" },
									// One reply is placed once, also when the cursor's write below was lost.
									requestId: `${threadKey(watch)}:${message.ts}`,
									whenBusy: "followUp",
								},
								root,
							),
						ctx,
					);
					if (!watches.value.some((other) => keyOf(other) === key)) return;
					now = { ...now, cursor: message.ts };
					await put(now, ctx);
				}
				sizes.set(key, size);
				retryAt.delete(key);
			} catch (error) {
				retryAt.set(key, Date.now() + RETRY_MS);
				if (ctx.abortSignal?.aborted !== true) reportError("rowan.slack: a reply did not reach its session", error, ctx);
			}
		};

		self.open(
			async (ctx) => {
				const rows = await self.tx(async (tx) => {
					const found: Watch[] = [];
					for await (const row of tx.rows(table, EVERY)) found.push(row);
					return found;
				}, ctx);
				watches.set(rows);
			},
			() => {},
		);
		self.onLive(async (ctx) => {
			for (const session of new Set(watches.value.map((watch) => watch.session))) register(session);
			while (ctx.abortSignal?.aborted !== true) {
				await Promise.all(watches.value.map((watch) => deliver(watch, ctx)));
				problem.set(watches.value.length === 0 ? null : (store.listenerProblem() ?? null));
				await pause(POLL_MS, ctx.abortSignal);
			}
		});
		return {
			watches: self.derive([watches], ([now]) => now),
			problem: self.derive([problem], ([now]) => now),
			add: async (watch, ctx) => {
				await put(watch, ctx);
				register(watch.session);
				return null;
			},
			remove: async (key, ctx) => {
				await self.tx(async (tx) => {
					tx.delete(table, key);
				}, ctx);
				watches.set(watches.value.filter((watch) => keyOf(watch) !== keyOf(key)));
				sizes.delete(keyOf(key));
				retryAt.delete(keyOf(key));
				register(key.session);
				return null;
			},
		};
	});
	// Held for the server's life: replies arrive with no page open.
	contribute(host, slackPlugin.id("keep-watching"), (self) => {
		self.get(SlackWatches, {});
	});

	thingServer(host, SlackBot, {
		implement: ({ self }) => {
			const watching = self.get(SlackWatches, {});
			return {
				watches: () => self.derive([watching.watches], ([watches]) => watches),
				problem: () => self.derive([watching.problem], ([problem]) => problem),
				send: ({ channel, text, threadTs }, ctx) =>
					told(async () => {
						const token = await getBotToken(ctx.abortSignal);
						const sent = await sendMessage(
							token,
							{ channel, text, ...(threadTs === undefined ? {} : { threadTs }) },
							ctx.abortSignal,
						);
						return { channel: sent.channel, ts: sent.ts ?? "" };
					}),
				channels: (_args, ctx) =>
					told(async () => {
						const channels = await listJoinedChannels(await getBotToken(ctx.abortSignal), ctx.abortSignal);
						return channels
							.map(({ id, name, is_private }) => ({ id, name: name ?? id, private: is_private === true }))
							.sort((a, b) => a.name.localeCompare(b.name));
					}),
				watch: async (thread, ctx) => {
					const known = watching.watches.value.find(
						(watch) => watch.session === thread.session && threadKey(watch) === threadKey(thread),
					);
					if (known !== undefined) return known;
					const about = await told(async () =>
						describeThread(slackClient(await getBotToken(ctx.abortSignal)), thread, ctx.abortSignal),
					);
					const since = slackTsNow();
					const { channelName, label, permalink } = about;
					const watch: Watch = { ...thread, since, cursor: since, channelName, label, permalink: permalink ?? "" };
					await watching.add(watch, ctx);
					return watch;
				},
				unwatch: async (thread, ctx) => {
					const watched = watching.watches.value.some(
						(watch) => watch.session === thread.session && threadKey(watch) === threadKey(thread),
					);
					if (watched) await watching.remove(thread, ctx);
					return watched;
				},
			};
		},
	});
});

/** Runs a Slack call; its failure reaches the caller in words (any other error would only say "internal"). */
async function told<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		throw invalid("args", error instanceof Error ? error.message : String(error));
	}
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
	return new Promise((resolve) => {
		const done = () => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", done);
			resolve();
		};
		const timer = setTimeout(done, ms);
		signal?.addEventListener("abort", done);
	});
}
