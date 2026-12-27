import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, pageHold } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { NextSession, PreviousSession, SessionKeys } from "./session-keys.tsx";

export default defineFacet((_host, self) => {
	for (const each of [PreviousSession, NextSession]) command(self, each);
	pageHold(self, SessionKeys);
	self.contribute(Translations, messages.translations);
});
