import { notificationsPlugin } from "./plugin.ts";

export const messages = notificationsPlugin.messages({
	en: {
		turnOn: "Turn on notifications",
		finished: "Finished",
		failed: "Failed",
	},
});
