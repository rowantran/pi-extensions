// Holds the server's configurable-provider window sync (ProviderOverrideSyncHandle) while a session's models are held: a session's
// models being live keeps the 400K context-window rule applied to every configurable provider.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { hold } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ProviderOverrideSyncHandle } from "./override-sync-contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, ModelProvider, () => ({
		effect: async (_effects, context) => {
			const held = hold(ProviderOverrideSyncHandle, {}, context);
			if (context.abortSignal?.aborted === true) held.release();
			else context.abortSignal?.addEventListener("abort", () => held.release(), { once: true });
		},
	}));
});
