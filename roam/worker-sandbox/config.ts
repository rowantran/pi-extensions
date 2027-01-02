// Pure configuration rules: patch application, mount merging, and VM settings comparison. Nothing here touches
// Pi Roam or Gondolin; the lifecycle and server modules call these functions.

import type { Mount, SandboxSettings, SettingsChange } from "badlogic-gondolin/contract";
import type {
	DefaultsPatch,
	EnableInput,
	ProjectPatch,
	ProjectSandboxState,
	SandboxDefaults,
} from "./contract.ts";

/** The settings a sandbox runs with, without its secrets (their values cannot be replaced by server code). */
export type VmSettings = Omit<SettingsChange, "secrets">;

/** A plain JSON copy (Chord's arguments can be tracking proxies). */
export function plain<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

/** The sandbox thing's name: "Sandbox (<project>)", or "Sandbox" when the project has no name. */
export function sandboxName(project: string): string {
	const name = Array.from(project.replace(/\s+/g, " ").trim()).slice(0, 100).join("");
	return name === "" ? "Sandbox" : `Sandbox (${name})`;
}

/** Patch fields that are not `undefined`. */
function defined<T extends Record<string, unknown>>(patch: T): Partial<T> {
	return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as Partial<T>;
}

/** Apply a global defaults patch over the current defaults. */
export function applyDefaultsPatch(current: SandboxDefaults, patch: DefaultsPatch): SandboxDefaults {
	return plain({ ...current, ...defined(patch) });
}

/** Apply a project patch over the current project state, keeping fields the patch leaves out. */
export function applyProjectPatch(base: ProjectSandboxState, patch: ProjectPatch): ProjectSandboxState {
	const kept = <T>(value: T | undefined, fallback: T): T => (value === undefined ? fallback : value);
	return {
		...base,
		hostFolder: patch.hostFolder ?? base.hostFolder,
		guestFolder: patch.guestFolder ?? base.guestFolder,
		extraMounts: patch.extraMounts ?? base.extraMounts,
		allowedHosts: kept(patch.allowedHosts, base.allowedHosts),
		memory: kept(patch.memory, base.memory),
		cpus: kept(patch.cpus, base.cpus),
		disk: kept(patch.disk, base.disk),
		idleMinutes: kept(patch.idleMinutes, base.idleMinutes),
	};
}

/** The state an enable request starts from: its optional folders fill in the stored state. */
export function withEnableInput(base: ProjectSandboxState, asked: EnableInput): ProjectSandboxState {
	const hostFolder = asked.hostFolder ?? base.hostFolder;
	const guestFolder = asked.guestFolder ?? (base.guestFolder !== "" ? base.guestFolder : hostFolder);
	return { ...base, hostFolder, guestFolder };
}

/** The project folder, global default mounts, and project extra mounts, in that order. */
export function mergedMounts(state: ProjectSandboxState, defaults: SandboxDefaults): Mount[] {
	return [
		{ host: state.hostFolder, guest: state.guestFolder, writable: true },
		...defaults.mounts,
		...state.extraMounts,
	];
}

/** The complete VM settings a project wants: its overrides, then the global defaults. */
export function wantedVmSettings(state: ProjectSandboxState, defaults: SandboxDefaults): VmSettings {
	return {
		mounts: mergedMounts(state, defaults),
		allowedHosts: state.allowedHosts ?? defaults.allowedHosts,
		memory: state.memory ?? defaults.memory,
		cpus: state.cpus ?? defaults.cpus,
		disk: state.disk ?? defaults.disk,
		idleMinutes: state.idleMinutes ?? defaults.idleMinutes,
	};
}

function mountKey(mount: Mount): string {
	return `${mount.host} -> ${mount.guest}${mount.writable ? " rw" : ""}`;
}

export function sameMounts(a: readonly Mount[], b: readonly Mount[]): boolean {
	return a.length === b.length && a.every((mount, at) => mountKey(mount) === mountKey(b[at]!));
}

/** Whether a running sandbox already has the mounts and resources the project wants. */
export function sameVmSettings(current: SandboxSettings, wanted: VmSettings): boolean {
	return (
		sameMounts(current.mounts, wanted.mounts) &&
		current.allowedHosts.length === wanted.allowedHosts.length &&
		current.allowedHosts.every((host, at) => host === wanted.allowedHosts[at]) &&
		current.memory === wanted.memory &&
		current.cpus === wanted.cpus &&
		current.disk === wanted.disk &&
		current.idleMinutes === wanted.idleMinutes
	);
}

export function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
