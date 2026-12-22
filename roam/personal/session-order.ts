/** The session `step` places from `current` in `sessions`, round the ends; from outside the list, its first or last. */
export function neighbour<Id>(sessions: readonly Id[], current: Id | undefined, step: 1 | -1): Id | undefined {
	const at = current === undefined ? -1 : sessions.indexOf(current);
	const next = at === -1 ? (step === 1 ? 0 : -1) : (at + step) % sessions.length;
	const found = sessions.at(next);
	return found === current ? undefined : found;
}
