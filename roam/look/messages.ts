import { lookPlugin } from "./plugin.ts";

export const messages = lookPlugin.messages({
	en: {
		showSidebar: "Show sidebar",
		someone: "Someone",
		agent: "Agent",
		subagentAnswered: (name: string) => `${name} reported`,
		subagentFailed: (name: string) => `${name} failed`,
		subagentStopped: (name: string) => `${name} was stopped`,
		subagentWrote: (name: string) => `${name} sent a message`,
		openSubagent: (name: string) => `Open ${name}`,
		openTab: "Open tab",
	},
});
