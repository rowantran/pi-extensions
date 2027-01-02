// The addon's adapter for Gondolin sandboxes: open one, create it at the project, and reconcile its settings without
// losing existing secrets.

import {
	type Ctx,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	type ThingId,
	thingsMessages,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	Sandbox,
	type SandboxId,
	type SandboxSettings,
	type SecretChange,
} from "badlogic-gondolin/contract";
import { sameVmSettings, sandboxName, type VmSettings } from "./config.ts";
import { workerSandboxPlugin } from "./plugin.ts";

function isNotGiven(error: unknown): boolean {
	if (!isChordError(error) || error.code !== "forbidden") return false;
	const message = (error.details as { readonly message?: { namespace?: string; key?: string } } | undefined)?.message;
	return message?.namespace === thingsMessages.namespace && message.key === "notGiven";
}

async function openSandbox(
	ctx: Ctx<PiRoamPrincipal>,
	workspace: WorkspaceId,
	sandbox: string,
): Promise<Reference<typeof Sandbox.contract> | undefined> {
	try {
		return await ctx.get(Sandbox.contract, { workspace, thing: sandbox as SandboxId });
	} catch (error) {
		if (isNotGiven(error)) return undefined;
		throw error;
	}
}

async function projectName(ctx: Ctx<PiRoamPrincipal>, workspace: WorkspaceId): Promise<string> {
	return (await ctx.get(Workspace, { workspace })).info.value.name;
}

async function nameSandbox(ctx: Ctx<PiRoamPrincipal>, sandbox: string, name: string): Promise<void> {
	const things = await ctx.get(Things, {});
	const current = await things.nameOf({ thing: sandbox as ThingId }, ctx);
	if (current !== null && current !== name) await things.rename({ thing: sandbox as ThingId, name }, ctx);
}

async function createSandbox(
	ctx: Ctx<PiRoamPrincipal>,
	workspace: WorkspaceId,
	name: string,
	wanted: VmSettings,
): Promise<string> {
	const things = await ctx.get(Things, {});
	const made = await makeThing(
		things,
		Sandbox,
		{
			workspace,
			name,
			input: { settings: { ...wanted, secrets: [] } },
			by: { kind: "plugin", plugin: workerSandboxPlugin.name },
		},
		ctx,
	);
	return made.thing;
}

function keptSecrets(current: SandboxSettings | null): SecretChange[] {
	return (current?.secrets ?? []).map((secret) => ({
		name: secret.name,
		hosts: [...secret.hosts],
		value: { kind: "kept" as const },
	}));
}

async function configureSandbox(
	ctx: Ctx<PiRoamPrincipal>,
	ref: Reference<typeof Sandbox.contract>,
	wanted: VmSettings,
): Promise<void> {
	if (ref.settings === undefined || ref.configure === undefined) {
		throw new Error("rowan.worker-sandbox: the sandbox settings are not reachable");
	}
	const current = ref.settings.value;
	if (current !== null && sameVmSettings(current, wanted)) return;
	await ref.configure({ settings: { ...wanted, secrets: keptSecrets(current) } }, ctx);
}

/** Reuse or create the project's sandbox and make it match `wanted`; returns the sandbox's thing id. */
export async function ensureSandbox(
	ctx: Ctx<PiRoamPrincipal>,
	workspace: WorkspaceId,
	currentId: string,
	wanted: VmSettings,
): Promise<string> {
	let ref = currentId === "" ? undefined : await openSandbox(ctx, workspace, currentId);
	const name = sandboxName(await projectName(ctx, workspace));
	if (ref === undefined) {
		const id = await createSandbox(ctx, workspace, name, wanted);
		ref = await openSandbox(ctx, workspace, id);
		if (ref === undefined) throw new Error("rowan.worker-sandbox: the new sandbox could not be opened");
		return id;
	}
	await nameSandbox(ctx, currentId, name);
	await configureSandbox(ctx, ref, wanted);
	return currentId;
}
