/** What a watch shows of its thread, read from Slack; refuses a conversation the bot cannot read. */
import type { ThreadRef } from "./contract.ts";
import type { SlackCall, SlackResponse } from "./slack-api.ts";

export interface ThreadDescription {
	/** "#darwin-public", "DM" or the channel ID. */
	channelName: string;
	/** Author and start of the thread's parent message. */
	label: string;
	permalink?: string;
}

export async function describeThread(call: SlackCall, ref: ThreadRef, signal?: AbortSignal): Promise<ThreadDescription> {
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
	return { channelName, label, permalink };
}
