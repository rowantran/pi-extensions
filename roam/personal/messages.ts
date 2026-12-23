import { personalPlugin } from "./plugin.ts";

export const messages = personalPlugin.messages({
	en: {
		turnOn: "Turn on notifications",
		finished: "Finished",
		failed: "Failed",
		previousSession: "Previous session",
		nextSession: "Next session",
		showSidebar: "Show sidebar",
		someone: "Someone",
		agent: "Agent",
		subagentAnswered: (name: string) => `${name} reported`,
		subagentFailed: (name: string) => `${name} failed`,
		subagentStopped: (name: string) => `${name} was stopped`,
		subagentWrote: (name: string) => `${name} sent a message`,
		openSubagent: (name: string) => `Open ${name}`,
		openTab: "Open tab",
		startedSubagent: "Started a subagent",
		startedNamed: (name: string) => `Started subagent ${name}`,
		startingSubagent: "Starting a subagent",
		startingNamed: (name: string) => `Starting subagent ${name}`,
		startedCount: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Started" : "started"} ${count === 1 ? "a subagent" : `${count} subagents`}`,
	},
});
