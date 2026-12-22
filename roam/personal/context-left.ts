/** What the CLI's footer keeps free for its automatic compaction. */
const RESERVE = 16_384;

export type ContextLeft = { readonly text: string; readonly level: "high" | "low" | "out" };

/** The CLI footer's "74% left": of `size` tokens but the reserve, with `used` taken; "? left" while unknown. */
export function contextLeft(used: number | undefined, size: number | undefined): ContextLeft {
	if (used === undefined || size === undefined) return { text: "? left", level: "high" };
	const limit = size > RESERVE ? size - RESERVE : size;
	const left = Math.max(0, ((limit - used) / limit) * 100);
	return { text: `${left.toFixed(0)}% left`, level: left < 10 ? "out" : left < 30 ? "low" : "high" };
}

/** A context window as the CLI writes it: 400k, 1.0M. */
export function windowText(size: number): string {
	return size < 1_000_000 ? `${Math.round(size / 1_000)}k` : `${(size / 1_000_000).toFixed(1)}M`;
}
