// Show sidebar, a button at the top left while a computer's sidebar is hidden (look.css hides it whole), as a phone has.
// The hidden sidebar stays on the page, so this presses its own button. look.css shows this one only then. It is
// declared as a part of the sidebar, since only what the app draws can take room in its top row, and drawn outside it.

import { IconButton } from "@earendil-works/elanor-react";
import { createPortal, DockToRightIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem, useTitleRow, useTitleRowRegion } from "@earendil-works/pi-roam/v1/web/chrome";
import { useState } from "react";
import { messages } from "./messages.ts";

export function ShowSidebar() {
	const { t } = useMessages(messages);
	const [corner, setCorner] = useState<HTMLElement | null>(null);
	// The session's tabs start after it.
	useTitleRowRegion(corner);
	const button = (
		<IconButton
			aria-label={t("showSidebar")}
			data-show-sidebar=""
			density="compact"
			hierarchy="tertiary"
			onClick={() => document.querySelector<HTMLElement>("[data-coding-rail-collapse]")?.click()}
			title={t("showSidebar")}
		>
			<DockToRightIcon />
		</IconButton>
	);
	// A bar of its own above the app (a desktop app's window) has its items at the left already.
	return useTitleRow() === null ? (
		<TitleBarItem>{button}</TitleBarItem>
	) : (
		createPortal(
			<div data-show-sidebar-corner="" ref={setCorner}>
				{button}
			</div>,
			document.body,
		)
	);
}
