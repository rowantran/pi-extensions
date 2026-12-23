// A subagent's start, inside the block of work it belongs to. Pi Roam's own card is `standalone`: each start is a row
// with a box of its own, and splits the block around it. This card is the same words without that, so a start is a step
// like any other. The subagents' bar above the message box still lists each one and opens its tab.
//
// Pi Roam keeps the first card of a tool in plugin order, which is by the plugin's folder: `roam/personal` comes before
// its `subagents`. It reports the second card in the browser's console.

import type { ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { spawnedName } from "./spawned-name.ts";

/** The tool that starts a subagent. */
export const SPAWN_TOOL = "pi__subagents__tools__spawn";

export const spawnCard: ToolCard = {
	describe: (call) => {
		const name = spawnedName(call.args);
		return name === undefined
			? { kind: "agent", verb: messages.message("startedSubagent") }
			: { kind: "agent", verb: messages.message("startedNamed", name), object: name };
	},
	running: (call) => {
		const name = spawnedName(call.args);
		return name === undefined
			? { kind: "agent", verb: messages.message("startingSubagent") }
			: { kind: "agent", verb: messages.message("startingNamed", name), object: name };
	},
	summary: (count, place) => ({ message: messages.message("startedCount", count, place), count }),
};
