// The session's name in the top bar, as the CLI's footer has it: bold, in the accent color (look.css). Pi Roam names it
// there only while the sidebar is hidden. A phone keeps Pi Roam's title, which has its place too. The browser's tab has
// the name on both.

import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useNarrowViewport, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import type { CodingScreenTitleProps } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf, reasonOf, SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect } from "react";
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

const NAME = ["info"] as const;

/** The browser tab's title: "Pi Roam", after the shown session's name if there is one. Pi Roam itself never changes it. */
export function TabTitle() {
	const held = useWorkspace(useShownWorkspace(), NAME);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const name = info?.kind === SessionWorkspace.name ? info.name : "";
	useEffect(() => {
		document.title = name === "" ? "Pi Roam" : `${name} -- Pi Roam`;
	}, [name]);
	return null;
}

/** Pi Roam's own title: a session's only on a phone, so a computer's bar has one. */
export function ScreenTitle({ shows, BuiltIn }: CodingScreenTitleProps) {
	const narrow = useNarrowViewport();
	return shows.kind === "session" && !narrow ? null : <BuiltIn shows={shows} />;
}
