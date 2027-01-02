import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ComputerIcon, SettingsIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { DefaultsKind, ProjectConfigKind } from "./contract.ts";
import { DEFAULTS_READ, DefaultsSettings } from "./defaults-settings.tsx";
import { messages } from "./messages.ts";
import { PROJECT_READ, ProjectSettings } from "./project-settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, DefaultsKind, {
		title: messages.message("defaultsTitle"),
		icon: SettingsIcon,
		views: [],
		configuration: true,
		settings: { component: DefaultsSettings, read: DEFAULTS_READ },
	});
	thingPage(self, ProjectConfigKind, {
		title: messages.message("projectTitle"),
		icon: ComputerIcon,
		views: [],
		configuration: true,
		settings: { component: ProjectSettings, read: PROJECT_READ },
	});
	self.contribute(Translations, messages.translations);
});
