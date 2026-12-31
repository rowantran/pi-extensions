// Internal server-host API between the public handlers in server.ts and the facet implementation: the enabled-project
// index and the project operations.

import { arr, method, nul, obj, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ProjectRef, ProjectSandboxState } from "./contract.ts";
import { workerSandboxPlugin } from "./plugin.ts";

const projectOpInput = () => obj({ workspace: WorkspaceId, thing: ThingId, state: ProjectSandboxState });

export const ProjectSandboxInternalApi = workerSandboxPlugin.local("internal-api", {
	version: 1,
	params: {},
	members: {
		projects: arr(ProjectRef),
		enable: method(projectOpInput(), ProjectSandboxState),
		sync: method(projectOpInput(), ProjectSandboxState),
		disable: method(projectOpInput(), ProjectSandboxState),
		syncAll: method(obj({}), nul()),
	},
});
