/** The Slack calls the bot makes, shared by the Pi CLI extension and the Pi Roam plugin. */

// Known channel name -> ID mappings, resolved locally to skip a lookup call.
const KNOWN_CHANNELS: Record<string, string> = {
	"rowan-log": "C0ACK1LAFDH",
};
const SLACK_API_BASE = "https://slack.com/api/";

export interface SlackResponse {
	ok: boolean;
	error?: string;
	response_metadata?: { next_cursor?: string };
	[key: string]: unknown;
}

export interface SlackChannel {
	id: string;
	name?: string;
	is_member?: boolean;
	is_private?: boolean;
	is_archived?: boolean;
}

export async function slackApi<T extends SlackResponse>(
	method: string,
	token: string,
	body: Record<string, unknown>,
	signal?: AbortSignal,
): Promise<T> {
	const response = await fetch(`${SLACK_API_BASE}${method}`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json; charset=utf-8",
		},
		body: JSON.stringify(body),
		signal,
	});

	if (!response.ok) {
		const retryAfter = response.headers.get("retry-after");
		const hint = response.status === 429 && retryAfter ? ` Retry after ${retryAfter} seconds.` : "";
		throw new Error(`Slack ${method} request failed with HTTP ${response.status}.${hint}`);
	}

	const result = (await response.json()) as T;
	if (!result.ok) {
		throw new Error(`Slack ${method} failed: ${result.error ?? "unknown_error"}.`);
	}
	return result;
}

// Lists only channels the bot has joined. conversations.list would page through
// every channel in the workspace (2,000+), which exceeds its Tier 2 rate limit
// and returns HTTP 429. The bot can only post in channels it has joined anyway.
export async function listJoinedChannels(token: string, signal?: AbortSignal): Promise<SlackChannel[]> {
	const channels: SlackChannel[] = [];
	let cursor = "";

	do {
		const result = await slackApi<SlackResponse & { channels?: SlackChannel[] }>(
			"users.conversations",
			token,
			{
				types: "public_channel,private_channel",
				exclude_archived: true,
				limit: 200,
				cursor,
			},
			signal,
		);
		channels.push(...(result.channels ?? []));
		cursor = result.response_metadata?.next_cursor ?? "";
	} while (cursor);

	return channels;
}

export async function resolveChannel(
	token: string,
	input: string,
	signal?: AbortSignal,
): Promise<{ id: string; display: string }> {
	const value = input.trim();
	if (/^[CDG][A-Z0-9]+$/i.test(value)) {
		return { id: value.toUpperCase(), display: value.toUpperCase() };
	}
	if (/^[UW][A-Z0-9]+$/i.test(value)) {
		// A user ID: open (or reuse) the bot's DM with that user.
		const user = value.toUpperCase();
		const result = await slackApi<SlackResponse & { channel?: { id?: string } }>(
			"conversations.open",
			token,
			{ users: user },
			signal,
		);
		const id = result.channel?.id;
		if (!id) throw new Error(`Slack conversations.open returned no DM channel for ${user}.`);
		return { id, display: `DM with ${user} (${id})` };
	}

	const name = value.replace(/^#/, "");
	const knownId = KNOWN_CHANNELS[name];
	if (knownId) {
		return { id: knownId, display: `#${name}` };
	}
	const channels = await listJoinedChannels(token, signal);
	const channel = channels.find((candidate) => candidate.name === name);
	if (!channel) {
		throw new Error(
			`walle_rowanbot has not joined Slack channel #${name}. Invite the bot to the channel first.`,
		);
	}
	return { id: channel.id, display: `#${channel.name ?? name}` };
}

/** Posts `text` to a channel, conversation or person (see `resolveChannel`), in a thread when given one. */
export async function sendMessage(
	token: string,
	message: { channel: string; text: string; threadTs?: string },
	signal?: AbortSignal,
): Promise<{ channel: string; display: string; ts?: string }> {
	const channel = await resolveChannel(token, message.channel, signal);
	const payload: Record<string, unknown> = { channel: channel.id, text: message.text };
	if (message.threadTs) payload.thread_ts = message.threadTs;
	const result = await slackApi<SlackResponse & { channel?: string; ts?: string }>("chat.postMessage", token, payload, signal);
	return { channel: result.channel ?? channel.id, display: channel.display, ts: result.ts };
}
