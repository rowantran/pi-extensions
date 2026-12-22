import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, pageHold } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { Notifications, TurnOn } from "./notifications.tsx";
import "./theme.css";

export default defineFacet((_host, self) => {
	command(self, TurnOn);
	pageHold(self, Notifications);
	self.contribute(Translations, messages.translations);
});
