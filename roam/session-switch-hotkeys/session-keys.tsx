// Previous session and Next session: a browser's tab keys for the sidebar, in the order it shows, round the ends. The
// sidebar stays drawn while it is hidden, so its rows are the order either way: pinned first, a folded project's left
// out. The keys are in the Pi's keybindings.json.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useCommand, useLinks } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { sessionSwitchHotkeysPlugin } from "./plugin.ts";
import { neighbour } from "./session-order.ts";
import { useShownWorkspace } from "../shared/shown-workspace.ts";

export const PreviousSession = {
	id: sessionSwitchHotkeysPlugin.id("previous-session"),
	title: messages.message("previousSession"),
	repeats: true,
} as const;

export const NextSession = {
	id: sessionSwitchHotkeysPlugin.id("next-session"),
	title: messages.message("nextSession"),
	repeats: true,
} as const;

const ROWS = ":is([data-coding-pinned-item], [data-coding-item-of='session']) [data-coding-row]";

function sessionsShown(): WorkspaceId[] {
	return [...document.querySelectorAll<HTMLElement>(ROWS)].map((row) => row.dataset.codingRow as WorkspaceId);
}

export function SessionKeys() {
	const shown = useShownWorkspace();
	const links = useLinks();
	const go = (step: 1 | -1) => () => {
		const session = neighbour(sessionsShown(), shown, step);
		if (session !== undefined) links.open({ kind: "workspace", workspace: session });
	};
	useCommand(PreviousSession, go(-1));
	useCommand(NextSession, go(1));
	return null;
}
