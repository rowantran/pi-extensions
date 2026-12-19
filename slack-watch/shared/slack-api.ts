/** A minimal Slack Web API client shared by the listener and the extension. */

export interface SlackResponse {
	ok: boolean;
	error?: string;
	response_metadata?: { next_cursor?: string };
	[key: string]: unknown;
}

export class SlackApiError extends Error {
	readonly code: string;
	/** Seconds Slack asked us to wait (HTTP 429). */
	readonly retryAfter?: number;

	constructor(message: string, code: string, retryAfter?: number) {
		super(message);
		this.code = code;
		this.retryAfter = retryAfter;
	}
}

export type SlackCall = <T extends SlackResponse>(
	method: string,
	args?: Record<string, string | number | boolean | undefined>,
	signal?: AbortSignal,
) => Promise<T>;

/** Calls Slack with form-encoded arguments, which every method accepts (JSON bodies work only for write methods). */
export function slackClient(token: string): SlackCall {
	return async <T extends SlackResponse>(
		method: string,
		args: Record<string, string | number | boolean | undefined> = {},
		signal?: AbortSignal,
	): Promise<T> => {
		const body = new URLSearchParams();
		for (const [key, value] of Object.entries(args)) if (value !== undefined) body.set(key, String(value));
		const response = await fetch(`https://slack.com/api/${method}`, {
			method: "POST",
			headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
			body,
			signal,
		});
		if (response.status === 429) {
			const retryAfter = Number(response.headers.get("retry-after") ?? "30");
			throw new SlackApiError(`Slack ${method} was rate limited; retry after ${retryAfter} seconds.`, "ratelimited", retryAfter);
		}
		if (!response.ok) throw new SlackApiError(`Slack ${method} failed with HTTP ${response.status}.`, `http_${response.status}`);
		const result = (await response.json()) as T;
		if (!result.ok) throw new SlackApiError(`Slack ${method} failed: ${result.error ?? "unknown_error"}.`, result.error ?? "unknown_error");
		return result;
	};
}
