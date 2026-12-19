import type { ThreadRef } from "../shared/contract.ts";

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
