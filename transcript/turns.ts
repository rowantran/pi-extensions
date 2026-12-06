/** Shared rules for how assistant turns are grouped in the transcript. */

export interface AssistantMessageLike {
	content: { type: string; text?: unknown; thinking?: unknown }[];
	stopReason?: string;
}

/**
 * True for a work turn: an assistant message that only thinks and calls tools, so it has no text
 * for the user. A reply has text, or an error that the message itself shows. Replies keep the
 * message background, and work turns are drawn with the tool calls on the default background.
 * A message that has not streamed anything yet counts as a work turn.
 */
export function isWorkTurn(message: AssistantMessageLike | undefined): boolean {
	if (!message) return true;
	if (message.content.some((block) => block.type === "text" && String(block.text ?? "").trim())) return false;
	if (message.stopReason === "length") return false;
	const hasToolCalls = message.content.some((block) => block.type === "toolCall");
	return hasToolCalls || (message.stopReason !== "aborted" && message.stopReason !== "error");
}
