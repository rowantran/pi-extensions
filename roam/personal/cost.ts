/** Durable's spend ledger of one conversation, as far as its cost goes: models' answers and tools' results. */
export type Ledger = Readonly<Record<"models" | "tools", Readonly<Record<string, { readonly cost: { readonly total: number } }>>>>;

/** What a ledger cost in dollars. */
export function costOf(ledger: Ledger | undefined): number {
	if (ledger === undefined) return 0;
	return [ledger.models, ledger.tools].flatMap(Object.values).reduce((sum, { cost }) => sum + cost.total, 0);
}

/** Dollars as the CLI's footer writes them. */
export function dollars(amount: number): string {
	return `$${amount.toFixed(3)}`;
}
