// When a session gets a new title, and whether its name is still an automatic one. The CLI's schedule
// (`auto-session-name.ts`): after the first run, at the user turns 4, 8, 16 and so on, and after each compaction.

import { FIRST_UPDATE_TURN } from "../../session-name/title.ts";

/** A conversation's naming so far: the last title given ("": none), the next turn due, the last compaction seen (0: none). */
export type Naming = { title: string; nextTurn: number; compaction: number };

export const UNNAMED: Naming = { title: "", nextTurn: FIRST_UPDATE_TURN, compaction: 0 };

/** Pi Roam names a session with its first message, cut at 100 characters; the cut may drop two more. */
const MESSAGE_NAME_MIN = 98;

/** Whether nobody chose `name`: it is the last title given, or before one, Pi Roam's own from the first message. */
export function isAutomatic(name: string, naming: Naming, firstMessage: string): boolean {
	if (naming.title !== "") return name === naming.title;
	const words = firstMessage.replace(/[\s\p{Cc}]+/gu, " ").trim();
	return name !== "" && words.startsWith(name) && name.length >= Math.min(words.length, MESSAGE_NAME_MIN);
}

/** Whether a title is due after `turns` user turns, `compaction` the latest one's entry (0: none). */
export function isDue(naming: Naming, turns: number, compaction: number): boolean {
	return naming.title === "" || compaction > naming.compaction || turns >= naming.nextTurn;
}

/** The naming once this check is spent, whether or not it gives a title: a failure waits for the next one. */
export function checked(naming: Naming, turns: number, compaction: number): Naming {
	let { nextTurn } = naming;
	while (nextTurn <= turns) nextTurn *= 2;
	return { ...naming, nextTurn, compaction };
}
