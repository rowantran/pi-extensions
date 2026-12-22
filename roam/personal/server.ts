import { type Api, defineFacet, type Model, plugin } from "@earendil-works/pi-roam/v1";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import { withWindow } from "./context-window.ts";
import { RecentSessions } from "./contract.ts";

type ModelAdjustment = (model: Model<Api>) => Model<Api>;

/** The Isara plugin's hook for a Pi's own model changes (its `contract.server.ts`), by name. */
const ModelAdjustments = plugin("isara.models").registry<ModelAdjustment, readonly ModelAdjustment[]>("adjustments", {
	version: 1,
});

export default defineFacet((host, self) => {
	serveSelections(host, [RecentSessions]);
	self.contribute(ModelAdjustments, withWindow);
});
