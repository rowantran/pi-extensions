// The addon's adapter for a project's fixed Session defaults: find its thing, read its folder on This device, and move
// its location to a sandbox or back to This device.

import {
	type Ctx,
	idOf,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	ThingsList,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type SessionDefaults, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";

async function projectDefaults(
	ctx: Ctx<PiRoamPrincipal>,
	workspace: WorkspaceId,
): Promise<{ ref: Reference<typeof SessionDefaultsKind.contract>; defaults: SessionDefaults }> {
	const listed = await ctx.get(ThingsList, { workspace, kind: SessionDefaultsKind.name, from: "" });
	const watching = await listed.list.watch(ctx);
	const row = watching.value.rows.findLast((each) => !each.hidden);
	await watching.stop();
	if (row === undefined) {
		throw invalid("args", "rowan.worker-sandbox: the project has no Session defaults", {
			message: messages.message("noDefaults"),
		});
	}
	const id = idOf(SessionDefaultsKind, row);
	if (id === undefined) {
		throw invalid("args", "rowan.worker-sandbox: the project's defaults thing has the wrong kind", {
			message: messages.message("noDefaults"),
		});
	}
	const ref = await ctx.get(SessionDefaultsKind.contract, { workspace, thing: id });
	const defaults = ref.defaults;
	if (defaults === undefined) {
		throw invalid("args", "rowan.worker-sandbox: the project's defaults are not readable", {
			message: messages.message("noDefaults"),
		});
	}
	return { ref, defaults: defaults.value };
}

function cannotChange(): Error {
	return new Error("rowan.worker-sandbox: the project's Session defaults cannot be changed");
}

/** The project's folder on This device, or an error when its Session defaults name another machine. */
export async function projectFolderOnDevice(
	ctx: Ctx<PiRoamPrincipal>,
	workspace: WorkspaceId,
	device: string,
): Promise<string> {
	const { defaults: project } = await projectDefaults(ctx, workspace);
	const location = project.location;
	if (location === null || location.kind !== "folder" || location.location.machine !== device) {
		throw invalid("args", "rowan.worker-sandbox: project's defaults are not on This device", {
			message: messages.message("notOnDevice"),
		});
	}
	return location.location.folder;
}

/** Point the project's Session defaults at the sandbox's guest folder when they do not already point there. */
export async function moveProjectToSandbox(
	ctx: Ctx<PiRoamPrincipal>,
	workspace: WorkspaceId,
	sandbox: string,
	guestFolder: string,
): Promise<void> {
	const { ref, defaults } = await projectDefaults(ctx, workspace);
	const current = defaults.location;
	if (
		current !== null &&
		current.kind === "folder" &&
		current.location.machine === sandbox &&
		current.location.folder === guestFolder
	) {
		return;
	}
	if (ref.setFields === undefined) throw cannotChange();
	await ref.setFields(
		{
			location: {
				kind: "folder",
				location: { machine: sandbox as unknown as MachineId, folder: guestFolder },
			},
		},
		ctx,
	);
}

/** Move the project's Session defaults back to This device when they still point at the sandbox. */
export async function restoreProjectLocation(
	ctx: Ctx<PiRoamPrincipal>,
	workspace: WorkspaceId,
	{ device, hostFolder, sandbox }: { device: string; hostFolder: string; sandbox: string },
): Promise<void> {
	const { ref, defaults } = await projectDefaults(ctx, workspace);
	const current = defaults.location;
	if (
		device === "" ||
		current === null ||
		current.kind !== "folder" ||
		current.location.machine !== sandbox
	) {
		return;
	}
	if (ref.setFields === undefined) throw cannotChange();
	await ref.setFields(
		{ location: { kind: "folder", location: { machine: device as unknown as MachineId, folder: hostFolder } } },
		ctx,
	);
}
