// Show sidebar, a button in the top bar while a computer's sidebar is hidden (look.css hides it whole), as a phone has.
// The hidden sidebar stays on the page, so this presses its own button. look.css shows this one only then.

import { IconButton } from "@earendil-works/elanor-react";
import { DockToRightIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { messages } from "./messages.ts";

export function ShowSidebar() {
	const { t } = useMessages(messages);
	return (
		<TitleBarItem>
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
		</TitleBarItem>
	);
}
