import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const WINDOW = 400_000;
const GPT = /(?:^|[./:_-])gpt-(?!oss\b)/i;
const OTHER = /(?:^|[./:_-])(?:claude-|gemini-[\d.]+-neon\b)/i;

type ChatModel = { id: string; contextWindow: number; isaraRoute?: { model?: string } };

function apply(model: ChatModel | undefined) {
	if (!model || model.contextWindow === WINDOW) return;
	// Isara aliases may not include the family name.
	const id = model.isaraRoute?.model ?? model.id;
	const gpt = GPT.test(id) || GPT.test(model.id);
	if (!gpt && !OTHER.test(id) && !OTHER.test(model.id)) return;
	// Only lift Pi's known GPT short-context default. Never expand other small windows.
	if (model.contextWindow > WINDOW || (gpt && model.contextWindow === 272_000)) {
		model.contextWindow = WINDOW;
	}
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
