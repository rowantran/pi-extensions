/** The parts of the Slack sign-in that need no host: the client from the CLI's config, and the pasted address. Pure. */

export interface SlackClient {
	clientId: string;
	clientSecret: string;
	callbackUrl: string;
	scope?: string;
}

/** The Slack client in the text of an `mcp.json`, or undefined when it has none that can sign in. */
export function clientOf(mcpJson: string): SlackClient | undefined {
	const servers = (JSON.parse(mcpJson) as { mcpServers?: Record<string, { oauth?: Partial<SlackClient> }> }).mcpServers;
	const { clientId, clientSecret, callbackUrl, scope } = servers?.slack?.oauth ?? {};
	if (!clientId || !clientSecret || !callbackUrl) return undefined;
	return { clientId, clientSecret, callbackUrl, ...(scope ? { scope } : {}) };
}

export type Returned = { kind: "code"; code: string; state: string } | { kind: "denied" } | { kind: "other" };

/** What a pasted address says: Slack's answer when it is the client's callback, else nothing usable. */
export function returnedBy(address: string, callbackUrl: string): Returned {
	const callback = new URL(callbackUrl);
	let url: URL;
	try {
		url = new URL(address.trim());
	} catch {
		return { kind: "other" };
	}
	if (url.origin !== callback.origin || url.pathname !== callback.pathname) return { kind: "other" };
	if (url.searchParams.has("error")) return { kind: "denied" };
	const code = url.searchParams.get("code");
	const state = url.searchParams.get("state");
	return code && state ? { kind: "code", code, state } : { kind: "other" };
}
