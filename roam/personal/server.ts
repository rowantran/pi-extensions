import { hostname } from "node:os";
import { type Api, defineFacet, type Model, plugin } from "@earendil-works/pi-roam/v1";
import { admitOwner, PageHeadScripts, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { branchOf } from "./branch.ts";
import { withWindow } from "./context-window.ts";
import { FolderFacts, RecentSessions } from "./contract.ts";
import { PASTE_SIGN_IN } from "./paste-sign-in.ts";

type ModelAdjustment = (model: Model<Api>) => Model<Api>;

/** The Isara plugin's hook for a Pi's own model changes (its `contract.server.ts`), by name. */
const ModelAdjustments = plugin("isara.models").registry<ModelAdjustment, readonly ModelAdjustment[]>("adjustments", {
	version: 1,
});

/** How often a shown folder's branch is read again. */
const BRANCH_MS = 2_000;

export default defineFacet((host, self) => {
	serveSelections(host, [RecentSessions]);
	host.serve(
		FolderFacts,
		({ folder }, _principal, _admitted, self) => {
			const branch = self.writable("");
			self.onLive(async (ctx) => {
				while (ctx.abortSignal?.aborted !== true) {
					branch.set(await branchOf(folder));
					await new Promise((resolve) => setTimeout(resolve, BRANCH_MS));
				}
			});
			return { branch: self.derive([branch], ([now]) => now), host: self.derive([], () => hostname()) };
		},
		{ admit: admitOwner },
	);
	self.contribute(ModelAdjustments, withWindow);
	self.contribute(PageHeadScripts, { source: PASTE_SIGN_IN, when: "signedOut" });
});
