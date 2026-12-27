/** The 400k context window rule of the CLI's `context-window.ts`, as a pure change of one model. */

const WINDOW = 400_000;
const GPT = /(?:^|[./:_-])gpt-(?!oss\b)/i;

type Windowed = { readonly id: string; readonly contextWindow: number; readonly isaraRoute?: { readonly model?: string } };

/** The window for a model id or route: cap every larger window, and lift GPT's known 272k default; smaller limits stay. */
export function windowOf(id: string, contextWindow: number, route?: string): number {
	const gpt = GPT.test(route ?? id) || GPT.test(id);
	return contextWindow > WINDOW || (gpt && contextWindow === 272_000) ? WINDOW : contextWindow;
}

export function withWindow<M extends Windowed>(model: M): M {
	const contextWindow = windowOf(model.id, model.contextWindow, model.isaraRoute?.model);
	return contextWindow === model.contextWindow ? model : { ...model, contextWindow };
}
