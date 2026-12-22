/** Which sessions finished between two looks at the list. */
export type Status = "failed" | "working" | "unread" | "idle";

/** The ids that were working before and are not now. One seen for the first time never counts. */
export function finished(before: ReadonlyMap<string, Status>, now: ReadonlyMap<string, Status>): string[] {
	return [...now].filter(([id, status]) => before.get(id) === "working" && status !== "working").map(([id]) => id);
}
