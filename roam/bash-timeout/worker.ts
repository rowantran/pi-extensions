// On a session's worker: a hook that gives every `bash` call a timeout before it runs, the model's own calls and those
// a script makes, and a prompt section that tells the model the limits (`limits.ts`).

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { type ConversationId, defineExtension, hook, section, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { guidance, MAIN, SUBAGENT, timeoutOf } from "./limits.ts";
import { bashTimeoutPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, bashTimeoutPlugin.id("limits"), (self) => {
		const settings = self.registry(SessionSettings);
		/** Whether `id` is a subagent: a conversation with a name in the session's settings (an archived one too). */
		const isSubagent = (id: ConversationId): boolean => {
			if (settings.value?.known !== true) return false;
			for (const [key, { name }] of settings.value.conversations)
				if (name !== undefined && conversationId(key) === id) return true;
			return false;
		};
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: bashTimeoutPlugin.id("limits"),
				hooks: [
					hook(ToolTask, {
						beforeTool: (call, api) => {
							if (call.name !== "bash") return undefined;
							// Checked against bash's parameters before the hook runs.
							const asked = call.arguments.timeout as number | undefined;
							const timeout = timeoutOf(asked, isSubagent(api.conversationId) ? SUBAGENT : MAIN);
							return timeout === asked ? undefined : { arguments: { ...call.arguments, timeout } };
						},
					}),
				],
				sections: [
					section("bash_timeout", ({ agent, conversationId: id }) => {
						if (!agent.tools.some((tool) => tool.name === "bash")) return undefined;
						const subagent = isSubagent(id);
						return guidance(subagent ? SUBAGENT : MAIN, subagent);
					}),
				],
			}),
		]);
	});
});
