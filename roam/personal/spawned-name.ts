// The name a call gives the subagent it starts, for the transcript's words (`spawn-card.ts`).

/** A call's arguments as a card gets them: whole, or the start of their JSON where a script's were too long to keep. */
type Args =
	| { readonly kind: "object"; readonly value: { readonly [key: string]: unknown } }
	| { readonly kind: "cut"; readonly text: string };

const NAME = /"name":"([^"\\]*)"/;

/** The subagent's name, if it can be read. The model wrote the arguments: anything may be there. */
export function spawnedName(args: Args): string | undefined {
	if (args.kind === "cut") return NAME.exec(args.text)?.[1];
	return typeof args.value.name === "string" ? args.value.name : undefined;
}
