// Project sandbox workflows: enable, sync, and disable. Each step does one thing and keeps the state reached so far,
// so a later failure leaves a useful `problem` and progress for the next retry.

import { stat } from "node:fs/promises";
import {
	type Ctx,
	invalid,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ProjectSandboxState } from "./contract.ts";
import { messageOf, wantedVmSettings, withWorktreeSkill } from "./config.ts";
import { thisDevice } from "./permissions.ts";
import { readDefaults } from "./defaults.ts";
import { messages } from "./messages.ts";
import { ensureSandbox } from "./gondolin.ts";
import { moveProjectToSandbox, projectFolderOnDevice, restoreProjectLocation } from "./session-defaults.ts";
import { prepareWorktreeSkill } from "./worktree-skill.ts";

export interface ProjectTarget {
	workspace: WorkspaceId;
	state: ProjectSandboxState;
}

interface ProjectFolders {
	hostFolder: string;
	guestFolder: string;
}

/** Keeps the progress made before a failure and records the failure on the returned state. */
async function withProblem(
	initial: ProjectSandboxState,
	run: (progress: ProjectSandboxState) => Promise<ProjectSandboxState>,
): Promise<ProjectSandboxState> {
	const progress = { ...initial };
	try {
		return await run(progress);
	} catch (error) {
		return { ...progress, problem: messageOf(error) };
	}
}

async function requireHostFolder(folder: string): Promise<void> {
	try {
		const info = await stat(folder);
		if (!info.isDirectory()) throw new Error("not a directory");
	} catch {
		throw invalid("args", `rowan.worker-sandbox: ${folder} is not a folder on This device`, {
			message: messages.message("missingFolder", folder),
		});
	}
}

async function enableFolders(
	ctx: Ctx<PiRoamPrincipal>,
	workspace: WorkspaceId,
	state: ProjectSandboxState,
): Promise<ProjectFolders> {
	let { hostFolder, guestFolder } = state;
	if (hostFolder === "") {
		const device = await thisDevice(ctx);
		hostFolder = await projectFolderOnDevice(ctx, workspace, device);
		if (guestFolder === "") guestFolder = hostFolder;
	}
	if (guestFolder === "") guestFolder = hostFolder;
	return { hostFolder, guestFolder };
}

async function applySandbox(
	ctx: Ctx<PiRoamPrincipal>,
	workspace: WorkspaceId,
	progress: ProjectSandboxState,
	defaults: Awaited<ReturnType<typeof readDefaults>>,
	folders: ProjectFolders,
): Promise<ProjectSandboxState> {
	const { hostFolder, guestFolder } = folders;
	await requireHostFolder(hostFolder);
	progress.hostFolder = hostFolder;
	progress.guestFolder = guestFolder;

	const wanted = withWorktreeSkill(wantedVmSettings(progress, defaults), await prepareWorktreeSkill());
	progress.sandbox = await ensureSandbox(ctx, workspace, progress.sandbox, wanted);
	await moveProjectToSandbox(ctx, workspace, progress.sandbox, guestFolder);
	return { ...progress, enabled: true, problem: null };
}

/** Enable a project's sandbox, discovering its folder from the project's Session defaults when not stored yet. */
export async function enableProject(
	ctx: Ctx<PiRoamPrincipal>,
	{ workspace, state }: ProjectTarget,
): Promise<ProjectSandboxState> {
	return withProblem(state, async (progress) => {
		const defaults = await readDefaults(ctx);
		const folders = await enableFolders(ctx, workspace, state);
		return applySandbox(ctx, workspace, progress, defaults, folders);
	});
}

/** Bring an enabled project's sandbox up to date with its state and the global defaults. */
export async function syncProject(
	ctx: Ctx<PiRoamPrincipal>,
	{ workspace, state }: ProjectTarget,
): Promise<ProjectSandboxState> {
	if (state.hostFolder === "") return { ...state, problem: null };
	return withProblem(state, async (progress) => {
		const defaults = await readDefaults(ctx);
		const folders = {
			hostFolder: state.hostFolder,
			guestFolder: state.guestFolder === "" ? state.hostFolder : state.guestFolder,
		};
		return applySandbox(ctx, workspace, progress, defaults, folders);
	});
}

/** Turn a project's sandbox off and restore the project's location to This device and its host folder. */
export async function disableProject(
	ctx: Ctx<PiRoamPrincipal>,
	{ workspace, state }: ProjectTarget,
): Promise<ProjectSandboxState> {
	return withProblem(state, async (progress) => {
		if (state.hostFolder !== "") {
			const device = await thisDevice(ctx);
			await restoreProjectLocation(ctx, workspace, {
				device,
				hostFolder: state.hostFolder,
				sandbox: state.sandbox,
			});
		}
		return { ...progress, enabled: false, problem: null };
	});
}
