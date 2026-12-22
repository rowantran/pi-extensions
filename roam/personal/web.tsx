import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, command, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { ComposerFooterView } from "@earendil-works/pi-roam/v1/web/transcript";
import { Footer } from "./footer.tsx";
import { matchLineHeight } from "./line-height.ts";
import { messages } from "./messages.ts";
import { Notifications, TurnOn } from "./notifications.tsx";
import "./theme.css";
import "./look.css";

export default defineFacet((_host, self) => {
	void matchLineHeight();
	self.contribute(Components, [componentOf(ComposerFooterView, Footer, { replaces: true })]);
	command(self, TurnOn);
	pageHold(self, Notifications);
	self.contribute(Translations, messages.translations);
});
