// The Slack bot on a session's worker: the agents' tools, and who may direct them while the session watches a thread.

import { agentTool, arr, bool, contribute, defineFacet, invalid, obj, opt, str, withTicks } from "@earendil-works/pi-roam/v1";
import { chord, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, type HeldThing, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { policySection } from "../../slack-watch/extension/format.ts";
import { parseThreadLink } from "../../slack-watch/extension/thread-link.ts";
import { SlackBot } from "./contract.ts";
import { slackPlugin } from "./plugin.ts";

const THREAD = {
	link: opt(str({ max: 2_000 })),
	channel: opt(str({ max: 200 })),
	threadTs: opt(str({ max: 40 })),
};
const THREAD_HELP = "a Slack `link` to its parent message or any reply, or `channel` (an ID) with `threadTs`";

export default defineFacet((host) => {
	contribute(host, slackPlugin.id("part"), (self) => {
		const { session } = self.registry(WorkerRuntime).value;
		thingHarness(self, SlackBot, (things) => {
			const held = things.at(-1);
			if (held === undefined || withTicks(held.ref, "use") === undefined) return {};
			return {
				description:
					"Slack as the bot walle_rowanbot: post messages, and watch threads. Use it for every Slack message you send.",
				tools: tools(() => useOf(held), session),
				prompt: [
					{
						key: "slack_thread_watch",
						render: () => {
							const watches = (withTicks(held.ref, "use")?.watches.value ?? []).filter(
								(watch) => watch.session === session,
							);
							return watches.length === 0
								? ""
								: policySection(watches)
										.replaceAll("slack_bot_send_message", agentTool(SlackBot.name, "send"))
										.replaceAll("slack_unwatch_thread", agentTool(SlackBot.name, "unwatch"));
						},
					},
				],
			};
		});
	});
});

function useOf(held: HeldThing<typeof SlackBot>) {
	const use = withTicks(held.ref, "use");
	if (use === undefined) throw invalid("args", "The Slack bot is no longer given to this session.");
	return use;
}

function tools(bot: () => ReturnType<typeof useOf>, session: Parameters<ReturnType<typeof useOf>["watch"]>[0]["session"]) {
	return [
		defineTool({
			name: agentTool(SlackBot.name, "send"),
			description:
				"Posts `text` as walle_rowanbot to `channel`: a channel ID (preferred; #rowan-log is C0ACK1LAFDH), a #name the " +
				"bot has joined, or a user ID (U…) for a DM. `threadTs` replies in that thread. To tag Rowan write " +
				"<@U0AAUUHUFRQ>. Answers `{ channel, ts }`.",
			parameters: obj({
				channel: str({ min: 1, max: 200 }),
				text: str({ min: 1, max: 40_000 }),
				threadTs: opt(str({ max: 40 })),
			}),
			structuredOutputSchema: obj({ channel: str(), ts: str() }),
			execute: async (args, _api, context) => answered(await chord((ctx) => bot().send(args, ctx), context)),
		}),
		defineTool({
			name: agentTool(SlackBot.name, "channels"),
			description: "Lists the channels walle_rowanbot has joined: `{ channels: [{ id, name, private }] }`.",
			parameters: obj({}),
			structuredOutputSchema: obj({ channels: arr(obj({ id: str(), name: str(), private: bool() })) }),
			replay: "safe",
			execute: async (_args, _api, context) =>
				answered({ channels: await chord((ctx) => bot().channels({}, ctx), context) }),
		}),
		defineTool({
			name: agentTool(SlackBot.name, "watch"),
			description:
				`Watches a Slack thread for this session until unwatched: ${THREAD_HELP}. Each new reply arrives here as a ` +
				'message starting with "Slack reply from", also after this session went idle. walle_rowanbot must be in the ' +
				"conversation. Answers the thread, and `problem` when replies aren't arriving now.",
			parameters: obj(THREAD),
			structuredOutputSchema: obj({
				channel: str(),
				threadTs: str(),
				channelName: str(),
				label: str(),
				problem: opt(str()),
			}),
			execute: async (args, _api, context) => {
				const { channel, threadTs, channelName, label } = await chord(
					(ctx) => bot().watch({ session, ...threadOf(args) }, ctx),
					context,
				);
				const problem = bot().problem.value;
				return answered({ channel, threadTs, channelName, label, ...(problem === null ? {} : { problem }) });
			},
		}),
		defineTool({
			name: agentTool(SlackBot.name, "unwatch"),
			description: `Stops watching a Slack thread: ${THREAD_HELP}. Answers \`{ stopped }\` (false: it wasn't watched).`,
			parameters: obj(THREAD),
			structuredOutputSchema: obj({ stopped: bool() }),
			execute: async (args, _api, context) =>
				answered({ stopped: await chord((ctx) => bot().unwatch({ session, ...threadOf(args) }, ctx), context) }),
		}),
	];
}

function threadOf(args: { readonly link?: string; readonly channel?: string; readonly threadTs?: string }) {
	if (args.link !== undefined) {
		const thread = parseThreadLink(args.link);
		if (thread === undefined) throw invalid("args", `Not a Slack message link: ${args.link}`);
		return thread;
	}
	if (args.channel !== undefined && args.threadTs !== undefined)
		return { channel: args.channel.toUpperCase(), threadTs: args.threadTs };
	throw invalid("args", "Give a Slack message link, or both channel and threadTs.");
}
