import { hostname } from "node:os";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { branchOf } from "./branch.ts";
import { FolderFacts } from "./contract.ts";

/** How often a shown folder's branch is read again. */
const BRANCH_MS = 2_000;

export default defineFacet((host, self) => {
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
});
