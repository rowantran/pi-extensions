// Chord storage handles: the persisted index of enabled projects and the per-thing values.

import { arr, obj } from "@earendil-works/pi-roam/v1";
import {
	DefaultsKind,
	EMPTY_PROJECT,
	INITIAL_DEFAULTS,
	ProjectConfigKind,
	ProjectRef,
	ProjectSandboxState,
	SandboxDefaults as SandboxDefaultsSchema,
} from "./contract.ts";
import { workerSandboxPlugin } from "./plugin.ts";

export const ProjectsDoc = workerSandboxPlugin.document("projects", {
	schema: obj({ projects: arr(ProjectRef) }),
	version: 1,
	initial: () => ({ projects: [] }),
	persist: true,
	checkpointWhen: () => true,
});

export const DefaultsValue = workerSandboxPlugin.thingValue(DefaultsKind, "config", {
	version: 1,
	schema: SandboxDefaultsSchema,
	empty: INITIAL_DEFAULTS,
});

export const ProjectValue = workerSandboxPlugin.thingValue(ProjectConfigKind, "state", {
	version: 1,
	schema: ProjectSandboxState,
	empty: EMPTY_PROJECT,
});
