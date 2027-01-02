// Project sandboxes on the server: the public Chord facet and thing handlers. Storage handles and the internal API
// live in storage.ts and internal-api.ts, workflows in workflows.ts, cross-plugin adapters in permissions.ts,
// defaults.ts, gondolin.ts and session-defaults.ts, and the pure configuration rules in config.ts.

import {
	type Context,
	type Ctx,
	defineFacet,
	invalid,
	type PiRoamPrincipal,
	reportError,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { requireThisDevice } from "./permissions.ts";
import { applyDefaultsPatch, applyProjectPatch, plain, withEnableInput } from "./config.ts";
import {
	DefaultsKind,
	ProjectConfigKind,
	type ProjectRef,
	type SandboxDefaults,
} from "./contract.ts";
import { ProjectSandboxInternalApi } from "./internal-api.ts";
import { messages } from "./messages.ts";
import { DefaultsValue, ProjectsDoc, ProjectValue } from "./storage.ts";
import { disableProject, enableProject, syncProject } from "./workflows.ts";

export default defineFacet((host) => {
	host.serve(ProjectSandboxInternalApi, (_params, self) => {
		const projects = self.document(ProjectsDoc);
		const runtime = self.registry(ServerRuntime);
		const root = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>, context: Context) =>
			runtime.value.host.root(async (ctx) => fn(ctx), context);

		const same = (a: ProjectRef, b: ProjectRef) => a.workspace === b.workspace && a.thing === b.thing;
		const record = async (ref: ProjectRef, ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
			await self.tx(async (tx) => {
				const draft = await tx.draft(projects);
				if (!draft.projects.some((each) => same(each, ref))) draft.projects = [...draft.projects, ref];
			}, ctx);
		};
		const forget = async (ref: ProjectRef, ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
			await self.tx(async (tx) => {
				const draft = await tx.draft(projects);
				draft.projects = draft.projects.filter((each) => !same(each, ref));
			}, ctx);
		};

		return {
			projects: self.derive([projects], ([{ projects }]) => projects),
			enable: async ({ workspace, thing, state }, ctx) => {
				const next = await root((rctx) => enableProject(rctx, { workspace, state }), ctx);
				if (next.enabled && next.problem === null) await record({ workspace, thing }, ctx);
				return next;
			},
			sync: ({ workspace, state }, ctx) =>
				root((rctx) => syncProject(rctx, { workspace, state }), ctx),
			disable: async ({ workspace, thing, state }, ctx) => {
				const next = await root((rctx) => disableProject(rctx, { workspace, state }), ctx);
				if (next.problem === null) await forget({ workspace, thing }, ctx);
				return next;
			},
			syncAll: async (_args, ctx) => {
				for (const ref of projects.value.projects) {
					try {
						await root(async (rctx) => {
							const target = await rctx.get(ProjectConfigKind.contract, {
								workspace: ref.workspace,
								thing: ref.thing,
							});
							await target.sync?.({}, rctx);
						}, ctx);
					} catch (error) {
						reportError(`rowan.worker-sandbox: syncing ${ref.workspace} failed`, error, ctx);
					}
				}
				return null;
			},
		};
	});

	thingServer(host, DefaultsKind, {
		values: [DefaultsValue],
		implement: ({ thing, workspace, caller, self }) => {
			const value = DefaultsValue.at(self, thing);
			const api = self.get(ProjectSandboxInternalApi, {});
			return {
				config: () => value.value,
				configure: async (patch, ctx) => {
					await requireThisDevice(caller, workspace, ctx);
					let merged: SandboxDefaults = value.value.value;
					await value.update((current) => {
						merged = applyDefaultsPatch(current, patch);
						return merged;
					}, ctx);
					await api.syncAll({}, ctx);
					return merged;
				},
			};
		},
	});

	thingServer(host, ProjectConfigKind, {
		values: [ProjectValue],
		implement: ({ thing, workspace, caller, self }) => {
			const value = ProjectValue.at(self, thing);
			const api = self.get(ProjectSandboxInternalApi, {});
			return {
				project: () => value.value,
				enable: async (asked, ctx) => {
					await requireThisDevice(caller, workspace, ctx);
					const base = value.value.value;
					const next = await api.enable({ workspace, thing, state: withEnableInput(base, asked) }, ctx);
					await value.update(() => plain(next), ctx);
					if (next.problem !== null) {
						throw invalid("args", `rowan.worker-sandbox: ${next.problem}`, {
							message: messages.message("enableFailed", next.problem),
						});
					}
					return next;
				},
				configure: async (patch, ctx) => {
					await requireThisDevice(caller, workspace, ctx);
					const base = value.value.value;
					const nextState = applyProjectPatch(base, patch);
					const next = nextState.enabled
						? await api.sync({ workspace, thing, state: nextState }, ctx)
						: { ...nextState, problem: null };
					await value.update(() => plain(next), ctx);
					return next;
				},
				sync: async (_args, ctx) => {
					await requireThisDevice(caller, workspace, ctx);
					const state = value.value.value;
					if (!state.enabled) return state;
					const next = await api.sync({ workspace, thing, state }, ctx);
					await value.update(() => plain(next), ctx);
					return next;
				},
				disable: async (_args, ctx) => {
					await requireThisDevice(caller, workspace, ctx);
					const state = value.value.value;
					const next = await api.disable({ workspace, thing, state }, ctx);
					await value.update(() => plain(next), ctx);
					return next;
				},
			};
		},
	});
});
