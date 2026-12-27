// Gives the Isara plugin's models the CLI extension's 400K context window (context-window.ts), through that plugin's
// ModelAdjustments registry.

import { type Api, defineFacet, type Model, plugin } from "@earendil-works/pi-roam/v1";
import { withWindow } from "./context-window.ts";

type ModelAdjustment = (model: Model<Api>) => Model<Api>;

/** The Isara plugin's hook for a Pi's own model changes (its `contract.server.ts`), by name. */
const ModelAdjustments = plugin("isara.models").registry<ModelAdjustment, readonly ModelAdjustment[]>("adjustments", {
	version: 1,
});

export default defineFacet((_host, self) => {
	self.contribute(ModelAdjustments, withWindow);
});
