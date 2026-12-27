import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const WINDOW = 400_000;
const GPT = /(?:^|[./:_-])gpt-(?!oss\b)/i;

type ChatModel = { id: string; contextWindow: number; isaraRoute?: { model?: string } };

/** The 400k rule: cap every larger window, and lift GPT's known 272k default; smaller limits stay. */
export function windowOf(id: string, contextWindow: number, route?: string): number {
	const gpt = GPT.test(route ?? id) || GPT.test(id);
	return contextWindow > WINDOW || (gpt && contextWindow === 272_000) ? WINDOW : contextWindow;
}

function apply(model: ChatModel | undefined) {
	if (!model) return;
	// Isara aliases may not include the family name.
	const contextWindow = windowOf(model.id, model.contextWindow, model.isaraRoute?.model);
	if (contextWindow !== model.contextWindow) model.contextWindow = contextWindow;
}

export default function contextWindow(pi: ExtensionAPI) {
	// Pi uses the selected object for compaction, and catalog objects for routed requests.
	// A background catalog refresh can replace those objects between prompts.
	function update(_: unknown, ctx: ExtensionContext) {
		apply(ctx.model);
		for (const model of ctx.modelRegistry.getAll()) apply(model);
		// Some providers build a separate snapshot for the picker and RPC.
		for (const model of ctx.modelRegistry.getAvailable()) apply(model);
		for (const { model } of ctx.scopedModels) apply(model);
	}

	pi.on("session_start", update);
	pi.on("model_select", update);
	pi.on("input", update);
}
