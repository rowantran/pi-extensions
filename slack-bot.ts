import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { withCompactToolRendering } from "./compact-tools.ts";
import { listJoinedChannels, sendMessage } from "./slack-bot/api.ts";
import { getBotToken } from "./slack-bot/token.ts";

export { resolveChannel } from "./slack-bot/api.ts";

export default function slackBotExtension(pi: ExtensionAPI) {
	pi = withCompactToolRendering(pi);
	pi.registerTool({
		name: "slack_bot_send_message",
		label: "Slack Bot: Send Message",
		description:
			"Send a Slack message as the walle_rowanbot bot through Slack Web API, using the bot token stored in the OS credential store (macOS Keychain or Linux Secret Service). Use this instead of Slack MCP for all Slack message sending.",
		promptSnippet: "Send Slack messages as walle_rowanbot through the Slack Web API",
		promptGuidelines: [
			"Use slack_bot_send_message whenever the user asks to send or post a Slack message; never use Slack MCP to send messages.",
			"Prefer channel IDs over names: #rowan-log is C0ACK1LAFDH. To DM a person, pass their user ID (U...); the tool opens the bot's DM with them.",
			"To tag @rowan in a Slack message, use <@U0AAUUHUFRQ>.",
		],
		parameters: Type.Object({
			channel: Type.String({
				description:
					"Slack channel name such as #rowan-log, a channel/conversation ID, or a user ID (U...) to DM that user. Prefer IDs; #rowan-log is C0ACK1LAFDH.",
			}),
			text: Type.String({ description: "Exact message text to send" }),
			threadTs: Type.Optional(
				Type.String({ description: "Parent message timestamp when sending a thread reply" }),
			),
		}),
		async execute(_toolCallId, params, signal) {
			const token = await getBotToken(signal);
			const sent = await sendMessage(token, params, signal);

			return {
				content: [
					{
						type: "text" as const,
						text: `Sent Slack message as walle_rowanbot to ${sent.display} (timestamp ${sent.ts ?? "unknown"}).`,
					},
				],
				details: {
					channel: sent.channel,
					channelDisplay: sent.display,
					timestamp: sent.ts,
				},
			};
		},
	});

	pi.registerTool({
		name: "slack_bot_list_channels",
		label: "Slack Bot: List Channels",
		description:
			"List active Slack channels that walle_rowanbot has joined, using its bot token from the OS credential store and the Slack Web API.",
		parameters: Type.Object({}),
		async execute(_toolCallId, _params, signal) {
			const token = await getBotToken(signal);
			const channels = (await listJoinedChannels(token, signal))
				.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""))
				.map((channel) => ({
					name: channel.name ?? channel.id,
					id: channel.id,
					private: Boolean(channel.is_private),
				}));

			const text =
				channels.length === 0
					? "walle_rowanbot has not joined any active channels."
					: channels
							.map(
								(channel) =>
									`#${channel.name} (${channel.id}, ${channel.private ? "private" : "public"})`,
							)
							.join("\n");

			return {
				content: [{ type: "text" as const, text }],
				details: { channels },
			};
		},
	});
}
