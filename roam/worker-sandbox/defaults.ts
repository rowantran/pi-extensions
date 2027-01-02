// Read the plugin's global Sandbox defaults thing from a project operation's server context.

import { type Ctx, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { DefaultsKind, type SandboxDefaults } from "./contract.ts";
import { messages } from "./messages.ts";

/** The global sandbox defaults. */
export async function readDefaults(ctx: Ctx<PiRoamPrincipal>): Promise<SandboxDefaults> {
	const things = await ctx.get(Things, {});
	const pi = await things.pi({}, ctx);
	const id = (await ctx.get(OneThing, { kind: DefaultsKind.name })).thing.value;
	if (id === "") {
		throw invalid("args", "rowan.worker-sandbox: Sandbox defaults is missing", {
			message: messages.message("noDefaults"),
		});
	}
	const ref = await ctx.get(DefaultsKind.contract, { workspace: pi, thing: id });
	const config = ref.config;
	if (config === undefined) {
		throw invalid("args", "rowan.worker-sandbox: Sandbox defaults is not readable", {
			message: messages.message("noDefaults"),
		});
	}
	return config.value;
}
