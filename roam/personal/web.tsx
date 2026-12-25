import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, command, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections, CodingScreenTitle } from "@earendil-works/pi-roam/v1/web/coding";
import { ComposerFooterView, SenderLine, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { FirefoxLinks } from "./firefox-links.tsx";
import { Footer } from "./footer.tsx";
import { messages } from "./messages.ts";
import { NoFocusZoom } from "./no-focus-zoom.ts";
import { Notifications, TurnOn } from "./notifications.tsx";
import { personalPlugin } from "./plugin.ts";
import { SenderLineView } from "./sender-line.tsx";
import { NextSession, PreviousSession, SessionKeys } from "./session-keys.tsx";
import { ScreenTitle, SessionTitle, TabTitle } from "./session-title.tsx";
import { ShowSidebar } from "./show-sidebar.tsx";
import { SPAWN_TOOL, spawnCard } from "./spawn-card.ts";
import "./theme.css";
import "./look.css";

export default defineFacet((_host, self) => {
	self.contribute(Components, [
		componentOf(ComposerFooterView, Footer, { replaces: true }),
		componentOf(CodingScreenTitle, ScreenTitle, { replaces: true }),
		componentOf(SenderLine, SenderLineView, { replaces: true }),
	]);
	toolCard(self, SPAWN_TOOL, spawnCard);
	self.contribute(CodingRailSections, [
		{ slot: "header", part: personalPlugin.id("show-sidebar"), order: 100, component: ShowSidebar },
	]);
	for (const each of [TurnOn, PreviousSession, NextSession]) command(self, each);
	for (const each of [Notifications, SessionKeys, SessionTitle, TabTitle, FirefoxLinks, NoFocusZoom]) pageHold(self, each);
	self.contribute(Translations, messages.translations);
});
