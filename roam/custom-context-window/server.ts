// Gives the Isara plugin's models the CLI extension's 400K context window (context-window.ts), through that plugin's
// ModelAdjustments registry, and serves the server side of the configurable providers' override sync (provider-override-sync.ts).

import { type Api, allow, constant, defineFacet, type Model, plugin } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { withWindow } from "./context-window.ts";
import { ProviderOverrideSyncHandle, ProviderOverrideSync } from "./override-sync-contract.ts";
import { syncProviderOverrideSyncHandle } from "./provider-override-sync.ts";

type ModelAdjustment = (model: Model<Api>) => Model<Api>;

/** The Isara plugin's hook for a Pi's own model changes (its `contract.server.ts`), by name. */
const ModelAdjustments = plugin("isara.models").registry<ModelAdjustment, readonly ModelAdjustment[]>("adjustments", {
	version: 1,
});

export default defineFacet((host, self) => {
	// Every configurable provider (pi-ai's built-in kinds, compatible endpoints): the 400k rule as contextWindow
	// overrides, kept in step while a session's worker holds ProviderOverrideSyncHandle (worker.ts).
	host.serve(ProviderOverrideSync, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		self.onLive((ctx) => syncProviderOverrideSyncHandle(runtime.value, ctx));
		return { active: constant(true) };
	});
	host.serve(
		ProviderOverrideSyncHandle,
		(_params, _principal, _admitted, self) => {
			const sync = self.get(ProviderOverrideSync, {});
			return { active: self.derive([sync.active], ([active]) => active) };
		},
		{ admit: () => constant(allow({})) },
	);
	self.contribute(ModelAdjustments, withWindow);
});
