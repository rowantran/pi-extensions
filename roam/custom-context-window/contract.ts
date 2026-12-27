import { bool, obj, Server } from "@earendil-works/pi-roam/v1";
import { customContextWindowPlugin } from "./plugin.ts";

/**
 * The server's sync of the 400k context-window rule onto configurable model providers' configuration overrides: live
 * while any session's worker holds it (`ModelWindows`).
 */
export const ModelWindowSync = customContextWindowPlugin.local("model-window-sync", {
	version: 1,
	params: {},
	members: { active: bool() },
});

/**
 * Holds `ModelWindowSync` on the server while a session's worker runs (the `ModelProvider` part's effect in
 * `worker.ts`): a session's models being held keeps the configurable providers' context windows at the 400k rule.
 */
export const ModelWindows = customContextWindowPlugin.remote("model-windows", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { active: bool() },
});
