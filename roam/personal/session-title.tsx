// The session's name in the top bar, as the CLI's footer has it: bold, in the accent color (look.css). Pi Roam names it
// there only while the sidebar is hidden. A phone keeps Pi Roam's title, which has its place too. The browser's tab has
// the name on both, after the bell while it rings (bell.ts).

import { RequestInbox, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld, useNarrowViewport, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import type { CodingScreenTitleProps } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf, reasonOf, SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useRef, useState } from "react";
import { asksHere, finishedUnseen, tabTitle } from "./bell.ts";
import type { Status } from "./finished.ts";
import { useShownWorkspace } from "./shown-workspace.ts";

const READ = ["info", "activity"] as const;

/** The title on a computer, whether the sidebar shows or not. */
export function SessionTitle() {
	const narrow = useNarrowViewport();
	const shown = useShownWorkspace();
	const held = useWorkspace(narrow ? undefined : shown, READ);
	if (held.kind !== "ready") return null;
	const { info, activity } = held.held.data;
	if (info.kind !== SessionWorkspace.name || info.name === "") return null;
	// The session is on the screen, so it is never unread.
	const row = { attention: activity.attention, summary: activity.summary, marks: {} };
	const status = markOf(row);
	return (
		<TitleBarTitle
			icon={status === "idle" ? undefined : <SessionMark reason={reasonOf(row)} status={status} />}
			title={<span data-session-title="">{info.name}</span>}
		/>
	);
}

/** Whether the window has the focus, following it. */
function useFocused(): boolean {
	const [focused, setFocused] = useState(() => document.hasFocus());
	useEffect(() => {
		const update = () => setFocused(document.hasFocus());
		update();
		window.addEventListener("focus", update);
		window.addEventListener("blur", update);
		return () => {
			window.removeEventListener("focus", update);
			window.removeEventListener("blur", update);
		};
	}, []);
	return focused;
}

const WAITING_MAX = 100;

/** Whether one of your waiting requests (the Inbox's Waiting for me) was asked in the session, following the Inbox. */
function useAsksHere(session: WorkspaceId | undefined): boolean {
	const hold = useHeld(RequestInbox, session === undefined ? undefined : {}, ["revision"]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const overlap = useAction(held).overlap;
	const [asks, setAsks] = useState(false);
	useEffect(() => {
		if (held === undefined || session === undefined) {
			setAsks(false);
			return;
		}
		let active = true;
		void overlap((ctx) => held.plain.actionablePage({ limit: WAITING_MAX }, ctx)).then((reply) => {
			if (active && reply.kind === "done") setAsks(asksHere(reply.value.rows, session));
		});
		return () => {
			active = false;
		};
	}, [held, revision, session, overlap]);
	return asks;
}

const NAME = ["info", "activity"] as const;

/**
 * The browser tab's title: "Pi Roam", after the shown session's name if there is one, after "🔔 " while the session
 * asks you something or finished while the window had no focus (bell.ts). Pi Roam itself never changes it.
 */
export function TabTitle() {
	const shown = useShownWorkspace();
	const held = useWorkspace(shown, NAME);
	const data = held.kind === "ready" ? held.held.data : undefined;
	const session = data?.info.kind === SessionWorkspace.name ? shown : undefined;
	const name = session === undefined ? "" : (data?.info.name ?? "");
	const status: Status | undefined =
		session === undefined || data === undefined
			? undefined
			: markOf({ attention: data.activity.attention, summary: data.activity.summary, marks: {} });
	const focused = useFocused();
	const asks = useAsksHere(session);
	// The last look, and whether the session rang since the window had the focus; a new session starts over.
	const seen = useRef<{ session?: WorkspaceId; status?: Status; rang: boolean }>({ rang: false });
	const before = seen.current.session === session ? seen.current : { rang: false };
	const rang = status === undefined ? false : finishedUnseen(before.rang, before.status, status, focused);
	useEffect(() => {
		seen.current = { session, status, rang };
	}, [session, status, rang]);
	const title = tabTitle(name, asks || rang);
	useEffect(() => {
		document.title = title;
	}, [title]);
	return null;
}

/** Pi Roam's own title: a session's only on a phone, so a computer's bar has one. */
export function ScreenTitle({ shows, BuiltIn }: CodingScreenTitleProps) {
	const narrow = useNarrowViewport();
	return shows.kind === "session" && !narrow ? null : <BuiltIn shows={shows} />;
}
