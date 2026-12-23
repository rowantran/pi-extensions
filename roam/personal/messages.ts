import { personalPlugin } from "./plugin.ts";

export const messages = personalPlugin.messages({
	en: {
		turnOn: "Turn on notifications",
		finished: "Finished",
		failed: "Failed",
		previousSession: "Previous session",
		nextSession: "Next session",
		showSidebar: "Show sidebar",
	},
});
