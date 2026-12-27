// The browser tab's title: "Pi Roam", after the shown session's name if there is one, after "🔔 " while the session
// asks you something or finished while the window had no focus (bell.ts). Pi Roam itself never changes it.

import { RequestInbox, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useRef, useState } from "react";
import type { Status } from "../shared/finished.ts";
import { useShownWorkspace } from "../shared/shown-workspace.ts";
import { asksHere, finishedUnseen, tabTitle } from "./bell.ts";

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
