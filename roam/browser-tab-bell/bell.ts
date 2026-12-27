// The tab's bell: the browser's form of the CLI's terminal bell, for whatever watches window titles (on Rowan's Mac,
// the AeroSpace workspace bar). The tab's title starts with "🔔 " while the session it shows needs a look: it asks you
// something, or it finished while the window was in the background, until the window gets the focus.

import type { Status } from "../shared/finished.ts";

/** What starts a ringing tab's title: Ghostty's bell marker. */
export const BELL = "🔔 ";

/** The tab's title: "Pi Roam", after the shown session's name if there is one, after the bell while it rings. */
export function tabTitle(name: string, ringing: boolean): string {
	const title = name === "" ? "Pi Roam" : `${name} -- Pi Roam`;
	return ringing ? BELL + title : title;
}

/**
 * Whether the session rang since the window last had the focus, after a look at its status. It rings once a run ends
 * (working, then anything else) while the window has no focus, and stops when the window has it. The first look
 * (`before` undefined: another session, or the page just opened) never rings.
 */
export function finishedUnseen(rang: boolean, before: Status | undefined, now: Status, focused: boolean): boolean {
	if (focused) return false;
	return rang || (before === "working" && now !== "working");
}

/** A waiting request as the Inbox lists it: where it was asked. */
export type WaitingRequest = {
	readonly workspace: string;
	readonly conversation?: { readonly session: string } | undefined;
};

/** Whether one of your waiting requests (an agent's question, an approval) was asked in this session. */
export function asksHere(requests: readonly WaitingRequest[], session: string): boolean {
	return requests.some((request) => request.workspace === session || request.conversation?.session === session);
}
