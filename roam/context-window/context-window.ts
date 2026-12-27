/** The 400k context window rule of the CLI's `context-window.ts`, as a pure change of one model. */

const WINDOW = 400_000;
const GPT = /(?:^|[./:_-])gpt-(?!oss\b)/i;
const OTHER = /(?:^|[./:_-])(?:claude-|gemini-[\d.]+-neon\b)/i;

type Windowed = { readonly id: string; readonly contextWindow: number; readonly isaraRoute?: { readonly model?: string } };

export function withWindow<M extends Windowed>(model: M): M {
	// Isara aliases may not include the family name.
	const names = [model.isaraRoute?.model ?? model.id, model.id];
	const gpt = names.some((name) => GPT.test(name));
	if (!gpt && !names.some((name) => OTHER.test(name))) return model;
	// Only GPT's known short-context default is lifted; other small windows are real limits.
	const changes = model.contextWindow > WINDOW || (gpt && model.contextWindow === 272_000);
	return changes ? { ...model, contextWindow: WINDOW } : model;
}
