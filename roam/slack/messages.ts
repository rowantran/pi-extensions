import { slackPlugin } from "./plugin.ts";

export const messages = slackPlugin.messages({
	en: {
		kindTitle: "Slack bot",
		tickRead: "See watched threads",
		tickUse: "Post and watch threads",
		tickManage: "Stop watches",
		watching: "Watched threads",
		none: "No session watches a thread. Ask an agent to watch one.",
		stop: "Stop watching",
		open: "Open in Slack",
		listenerDown: (problem: string) => `Replies aren't arriving: ${problem}.`,
		chip: (what: string) => `Slack: ${what}`,
	},
});
