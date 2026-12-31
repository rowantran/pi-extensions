// Chord thing schemas: Pi Roam stores, validates, syncs and renders things from these runtime schemas (obj, opt,
// arr, union, ...), not TypeScript-only types. `Static<typeof Schema>` gives the matching TypeScript type.
import {
	arr,
	bool,
	editor,
	int,
	method,
	nul,
	obj,
	opt,
	str,
	ThingId,
	union,
	viewer,
	type Static,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DEFAULT_SETTINGS, FullPath, HostPattern, Mount } from "badlogic-gondolin/contract";
import { messages } from "./messages.ts";
import { workerSandboxPlugin } from "./plugin.ts";

const mounts = () => arr(Mount, { max: 32 });
const hosts = () => arr(HostPattern, { max: 200 });

/** Resource limits shared by the defaults, project state, and both patch shapes. */
function limits() {
	return {
		memory: int({ min: 256, max: 65_536 }),
		cpus: int({ min: 1, max: 64 }),
		disk: int({ min: 1, max: 1024 }),
		idleMinutes: int({ min: 0, max: 10_080 }),
	};
}

function nullableLimits() {
	const base = limits();
	return {
		memory: union([base.memory, nul()]),
		cpus: union([base.cpus, nul()]),
		disk: union([base.disk, nul()]),
		idleMinutes: union([base.idleMinutes, nul()]),
	};
}

function optionalLimits() {
	const base = limits();
	return {
		memory: opt(base.memory),
		cpus: opt(base.cpus),
		disk: opt(base.disk),
		idleMinutes: opt(base.idleMinutes),
	};
}

function optionalNullableLimits() {
	const base = limits();
	return {
		memory: opt(union([base.memory, nul()])),
		cpus: opt(union([base.cpus, nul()])),
		disk: opt(union([base.disk, nul()])),
		idleMinutes: opt(union([base.idleMinutes, nul()])),
	};
}

/** Global sandbox defaults: extra folders, allowed hosts, resources and idle time shared by every project. */
export const SandboxDefaults = obj({
	mounts: mounts(),
	allowedHosts: hosts(),
	...limits(),
});
export type SandboxDefaults = Static<typeof SandboxDefaults>;

/** What a project override says; fields left out follow the defaults. */
export const ProjectSandboxState = obj({
	enabled: bool(),
	/** The project's folder on This device; kept here because the project's location now names the sandbox. */
	hostFolder: str({ max: 4096 }),
	/** Its folder in the sandbox; the same path unless set otherwise. */
	guestFolder: str({ max: 4096 }),
	/** Additional folders linked into this project, after its own folder and the global default mounts. */
	extraMounts: mounts(),
	/** `null`: the global defaults' hosts. */
	allowedHosts: union([hosts(), nul()]),
	...nullableLimits(),
	/** The Gondolin sandbox this project uses (`""`: none yet). */
	sandbox: str({ max: 200 }),
	/** Why the last sync failed, or `null`. */
	problem: union([str(), nul()]),
});
export type ProjectSandboxState = Static<typeof ProjectSandboxState>;

/** The fields a change of the global defaults may set; left out, each stays as it is. */
export const DefaultsPatch = obj({
	mounts: opt(mounts()),
	allowedHosts: opt(hosts()),
	...optionalLimits(),
});
export type DefaultsPatch = Static<typeof DefaultsPatch>;

/** The fields a change of a project's sandbox may set; left out, each stays as it is. */
export const ProjectPatch = obj({
	hostFolder: opt(FullPath),
	guestFolder: opt(FullPath),
	extraMounts: opt(mounts()),
	allowedHosts: opt(union([hosts(), nul()])),
	...optionalNullableLimits(),
});
export type ProjectPatch = Static<typeof ProjectPatch>;

/** What enabling a project's sandbox takes: the host folder and guest folder left out follow the project's folder. */
export const EnableInput = obj({
	hostFolder: opt(FullPath),
	guestFolder: opt(FullPath),
});
export type EnableInput = Static<typeof EnableInput>;

/** A pointer from the index to a project's config thing. */
export const ProjectRef = obj({ workspace: WorkspaceId, thing: ThingId });
export type ProjectRef = Static<typeof ProjectRef>;

/** The global defaults: one thing at Pi, in effect for every project. */
export const DefaultsKind = workerSandboxPlugin.thing("defaults", {
	version: 1,
	seed: { name: "Sandbox defaults", input: {} },
	input: obj({}),
	state: { config: SandboxDefaults },
	methods: {
		configure: method(DefaultsPatch, SandboxDefaults),
	},
	ticks: {
		read: { label: messages.message("tickReadDefaults"), gives: ["config"], atLeast: viewer },
		edit: {
			label: messages.message("tickEditDefaults"),
			gives: ["read", "configure"],
			atLeast: { people: editor, agents: editor },
		},
	},
});

/** A project's sandbox configuration and state: one thing at a project. */
export const ProjectConfigKind = workerSandboxPlugin.thing("project", {
	version: 1,
	make: { atLeast: { people: editor, agents: editor } },
	input: obj({}),
	state: { project: ProjectSandboxState },
	methods: {
		enable: method(EnableInput, ProjectSandboxState),
		configure: method(ProjectPatch, ProjectSandboxState),
		sync: method(obj({}), ProjectSandboxState),
		disable: method(obj({}), ProjectSandboxState),
	},
	ticks: {
		read: { label: messages.message("tickReadProject"), gives: ["project"], atLeast: viewer },
		edit: {
			label: messages.message("tickEditProject"),
			gives: ["read", "enable", "configure", "sync", "disable"],
			atLeast: { people: editor, agents: editor },
		},
	},
});

/** The global sandbox defaults before anyone changes them. */
export const INITIAL_DEFAULTS: SandboxDefaults = {
	mounts: [],
	allowedHosts: [...DEFAULT_SETTINGS.allowedHosts],
	memory: DEFAULT_SETTINGS.memory,
	cpus: DEFAULT_SETTINGS.cpus,
	disk: DEFAULT_SETTINGS.disk,
	idleMinutes: DEFAULT_SETTINGS.idleMinutes,
};

/** A project's sandbox state before it is enabled. */
export const EMPTY_PROJECT: ProjectSandboxState = {
	enabled: false,
	hostFolder: "",
	guestFolder: "",
	extraMounts: [],
	allowedHosts: null,
	memory: null,
	cpus: null,
	disk: null,
	idleMinutes: null,
	sandbox: "",
	problem: null,
};
