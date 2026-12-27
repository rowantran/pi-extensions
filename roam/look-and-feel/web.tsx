import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections, CodingScreenTitle } from "@earendil-works/pi-roam/v1/web/coding";
import { ComposerFooterView, SenderLine } from "@earendil-works/pi-roam/v1/web/transcript";
import { Footer } from "./footer.tsx";
import { messages } from "./messages.ts";
import { NoFocusZoom } from "./no-focus-zoom.ts";
import { lookAndFeelPlugin } from "./plugin.ts";
import { SenderLineView } from "./sender-line.tsx";
import { ScreenTitle, SessionTitle } from "./session-title.tsx";
import { ShowSidebar } from "./show-sidebar.tsx";
import "./theme.css";
import "./look.css";

export default defineFacet((_host, self) => {
	self.contribute(Components, [
		componentOf(ComposerFooterView, Footer, { replaces: true }),
		componentOf(CodingScreenTitle, ScreenTitle, { replaces: true }),
		componentOf(SenderLine, SenderLineView, { replaces: true }),
	]);
	self.contribute(CodingRailSections, [
		{ slot: "header", part: lookAndFeelPlugin.id("show-sidebar"), order: 100, component: ShowSidebar },
	]);
	for (const each of [SessionTitle, NoFocusZoom]) pageHold(self, each);
	self.contribute(Translations, messages.translations);
});
