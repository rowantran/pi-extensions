import { sessionKeysPlugin } from "./plugin.ts";

export const messages = sessionKeysPlugin.messages({
	en: {
		previousSession: "Previous session",
		nextSession: "Next session",
	},
});
