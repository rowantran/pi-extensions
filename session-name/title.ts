/** What a session's title is made from and how it reads: shared by the CLI's `auto-session-name.ts` and Pi Roam's. */

import { readFileSync } from "node:fs";

const MAX_MESSAGES = 6;
const MAX_MESSAGE_CHARS = 1500;
const MAX_TITLE_CHARS = 80;
const MAX_TITLE_WORDS = 12;
const MAX_SUMMARY_CHARS = MAX_MESSAGES * MAX_MESSAGE_CHARS;

/** The user turn of the first update; each later one is at twice the turn before. */
export const FIRST_UPDATE_TURN = 4;

export const INSTRUCTIONS = [
	"You name coding-agent sessions so a user can tell them apart in a list.",
	"Reply with ONE short, descriptive title of at most 80 characters that says what the user is working on,",
	'for example "Fix the login redirect loop" or "Add CSV export".',
	"Use normal words and spaces, in the conversation's language. Reply with the title only, without quotes, markdown, or explanation.",
].join(" ");

/** `{"model": "provider/id"}` pins the naming model; `{"enabled": false}` turns naming off. */
export function readConfig(path: string): { enabled: boolean; model?: string } {
	let value: Record<string, unknown>;
	try {
		value = JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { enabled: true };
		throw new Error(`Cannot read ${path}: ${String(error)}`);
	}
	if (!value || typeof value !== "object" || Array.isArray(value)
		|| Object.keys(value).some((key) => key !== "model" && key !== "enabled")
		|| (value.enabled !== undefined && typeof value.enabled !== "boolean")
		|| (value.model !== undefined && (typeof value.model !== "string" || !/^[^\s/]+\/\S+$/.test(value.model)))) {
		throw new Error(`Invalid ${path}. Expected {"model": "provider/id"} and optional "enabled": false.`);
	}
	return { enabled: value.enabled !== false, model: value.model as string | undefined };
}

/** A message's visible text: no thinking, tool calls, tool output, or images. */
export function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content.flatMap((block) => block?.type === "text" && typeof block.text === "string" ? [block.text] : []).join("\n");
}

/** What the user or the assistant said in one message. */
export type Said = { readonly role: "user" | "assistant"; readonly text: string };

/** Keep the goals and recent progress if a summary exceeds the input budget. */
export function summaryText(summary: string, budget = MAX_SUMMARY_CHARS): string | undefined {
	const text = summary.trim();
	// pi-openai-server-compaction uses this note when its portable summary fails.
	if (!text || text.startsWith("OpenAI remote compaction applied for ")) return undefined;
	const half = Math.floor(budget / 2);
	return text.length <= budget ? text : `${text.slice(0, half)}\n…\n${text.slice(-half)}`;
}

/** Recent user and assistant text, bounded. Undefined until both exist. */
export function excerptOf(said: readonly Said[], recentOnly = false, maxMessages = MAX_MESSAGES): string | undefined {
	const messages = said.flatMap(({ role, text: raw }) => {
		const text = raw.replace(/\s+/g, " ").trim();
		if (!text) return [];
		return [{ role, text: text.length > MAX_MESSAGE_CHARS ? `${text.slice(0, MAX_MESSAGE_CHARS)}…` : text }];
	});
	if (!messages.some((m) => m.role === "user") || !messages.some((m) => m.role === "assistant")) return undefined;
	// Keep the opening request for initial naming, but let updates follow recent work.
	const selected = messages.length <= maxMessages ? messages : recentOnly
		? messages.slice(-maxMessages) : [messages[0], ...messages.slice(-(maxMessages - 1))];
	return selected.map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.text}`).join("\n\n");
}

/**
 * The conversation as the naming model reads it. `compaction` is the latest one: its summary and what was said from its
 * first kept message on. `afterCompaction`: no title was made since it.
 */
export function titleContext(
	said: readonly Said[],
	compaction: { readonly summary: string; readonly kept: readonly Said[] } | undefined,
	initial: boolean,
	afterCompaction: boolean,
): string | undefined {
	if (compaction === undefined) return excerptOf(said, !initial);
	const { summary, kept } = compaction;
	const recentText = () => excerptOf(kept, true) ?? excerptOf(said, true);
	if (!afterCompaction) return recentText();
	// Reserve room for the latest two messages, including retries after compaction.
	const recent = excerptOf(kept, true, 2);
	const bounded = summaryText(summary, MAX_SUMMARY_CHARS - (recent?.length ?? 0));
	if (!bounded) return recentText();
	return recent ? `${bounded}\n\nRecent conversation:\n${recent}` : bounded;
}

/** Keep one display-safe line, preserving case, punctuation, and non-ASCII text. */
export function normalizeTitle(text: string): string | undefined {
	const line = text.split("\n").map((value) => value.trim()).find(Boolean) ?? "";
	const title = line.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").replace(/\s+/g, " ")
		.replace(/^["'`“‘]+|["'`”’]+$/g, "").trim();
	// Reject an answer-shaped response before truncation can disguise it.
	if (title.split(/\s+/).length > MAX_TITLE_WORDS) return undefined;
	return Array.from(title).slice(0, MAX_TITLE_CHARS).join("").trim() || undefined;
}
