// Access checks for project sandbox actions. Server code calls Gondolin's thing methods without its own machine-rule
// checks, so the addon checks This device here: people need Use, agents need Work.

import {
	type Caller,
	type Ctx,
	forbidden,
	type PiRoamPrincipal,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { machineAnswer, machineAvailable } from "@earendil-works/pi-roam/v1/server/environments";
import { messages } from "./messages.ts";

/** The id of This device's machine thing (`""` when there is none). */
export async function thisDevice(ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	return (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
}

/** Require the caller to use or work on This device, depending on whether they are a person or an agent. */
export async function requireThisDevice(
	caller: Caller,
	workspace: WorkspaceId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	if (caller.kind === "server") return;
	const device = await thisDevice(ctx);
	if (device === "") {
		throw forbidden("rowan.worker-sandbox: This device is missing", { message: messages.message("noDevice") });
	}
	const things = await ctx.get(Things, {});
	const answer = await machineAnswer(things, workspace, device as ThingId, caller, ctx);
	if (machineAvailable(caller, answer)) return;
	if (caller.kind === "agent") {
		throw forbidden("rowan.worker-sandbox: agents set up a project sandbox only where they may work on This device", {
			message: messages.message("noWork"),
		});
	}
	throw forbidden("rowan.worker-sandbox: setting up a project sandbox needs Use of This device here", {
		message: messages.message("noDevice"),
	});
}
