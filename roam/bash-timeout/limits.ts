/** The timeouts of `bash` calls, as pure functions of a call's own `timeout`. In seconds, as `bash` takes them. */

export type Limits = {
	/** The timeout of a call that sets none. */
	readonly default: number;
	/** The longest timeout a call may set; a longer one is lowered to it. */
	readonly max: number;
};

/** A conversation a person talks to: a long command there keeps them waiting. */
export const MAIN: Limits = { default: 120, max: 600 };

/** A subagent, where AGENTS.md sends long commands. */
export const SUBAGENT: Limits = { default: 600, max: 1_800 };

/** The timeout a call runs with. One `bash` refuses (zero, negative) is left as it is, so the model gets its error. */
export function timeoutOf(asked: number | undefined, limits: Limits): number {
	return Math.min(asked ?? limits.default, limits.max);
}

/** What the model reads about its limits: `bash`'s own description says that it has no default timeout. */
export function guidance(limits: Limits, subagent: boolean): string {
	return (
		`Every bash call here has a timeout, also inside scripts: ${limits.default} seconds when you set none, ` +
		`${limits.max} at most (a longer one is lowered). Set \`timeout\` to what the command should need. ` +
		(subagent
			? "For a command that needs longer, use a terminal, or split the work."
			: `For a command that needs longer, spawn a subagent to run it (its bash calls may take ${SUBAGENT.max} seconds), or use a terminal.`) +
		" After a timeout, find out why the command was slow before you run it again with a longer one."
	);
}
