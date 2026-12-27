// Applies the 400k rule to every configurable model provider on the server by setting the providers plugin's own
// per-model contextWindow overrides: pi-ai's built-in providers (OpenRouter, Anthropic, OpenAI, Google, ...) and
// compatible endpoints. The Isara plugin's models are adjusted by its ModelAdjustments hook (server.ts); provider
// kinds with no configuration (Radius, for example) are left alone.
//
// The sync runs while any session's worker holds ProviderOverrideSyncHandle (the ModelProvider part's effect in worker.ts),
// checking each provider's models every few seconds. An override is set only when a model's effective context window
// differs from windowOf's answer, so smaller limits and the plugin's own overrides stay, and a steady provider costs
// no writes.

import {
	type Context,
	type Ctx,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	ThingsList,
	type Watchable,
	reportError,
} from "@earendil-works/pi-roam/v1";
import {
	type BuiltInModelProvider,
	CompatibleKind,
	type ModelId,
	type ModelInfo,
	ModelProvider,
	builtInModelProviders,
} from "@earendil-works/pi-roam/v1/providers";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { windowOf } from "./context-window.ts";

/** How often the vendored providers are checked again while a session's models are live. */
const CHECK_MS = 2_000;

/** The provider kinds whose configuration has model overrides. */
type ConfigurableKind = BuiltInModelProvider | typeof CompatibleKind;

/** The part of a configurable provider thing's reference the sync reads and changes. */
type ProviderRef = {
	readonly models: Watchable<{ readonly rows: readonly ModelInfo[] }>;
	setOverride(
		args: { readonly model: ModelId; readonly patch: Readonly<Record<string, unknown>> },
		context: Ctx<PiRoamPrincipal>,
	): Promise<unknown>;
	release(): void;
};

/** pi-ai's built-in provider kinds (OpenRouter, Anthropic, OpenAI, Google, ...) and compatible endpoints, by kind name. */
export function configurableKinds(): ReadonlyMap<string, ConfigurableKind> {
	const kinds = new Map<string, ConfigurableKind>();
	for (const Kind of builtInModelProviders()) kinds.set(Kind.name, Kind);
	kinds.set(CompatibleKind.name, CompatibleKind);
	return kinds;
}

/** Keeps every configurable provider's models at the 400k rule while context is live (the sync object's life). */
export async function syncProviderOverrideSyncHandle(runtime: ServerRuntime, context: Context): Promise<void> {
	const kinds = configurableKinds();
	const reported = new Set<string>();
	await runtime.host.root(async (root) => {
		const aborted = () => root.abortSignal?.aborted === true;
		while (!aborted()) {
			try {
				await syncOnce(root, kinds, reported);
			} catch (error) {
				if (!aborted()) reportError("rowan.custom-context-window: syncing model context windows", error, context);
			}
			await pause(CHECK_MS, root.abortSignal);
		}
	}, context);
}

/** One pass over every configurable provider listed at Global: set contextWindow where a model differs from the rule. */
async function syncOnce(
	root: Ctx<PiRoamPrincipal>,
	kinds: ReadonlyMap<string, ConfigurableKind>,
	reported: Set<string>,
): Promise<void> {
	const listed = await root.get(ThingsList, { workspace: PI_WORKSPACE, kind: ModelProvider.name, from: "" });
	let rows: readonly { readonly thing: string; readonly kind: string }[];
	try {
		const watch = await listed.list.watch(root);
		try {
			rows = watch.value.rows;
		} finally {
			await watch.stop();
		}
	} finally {
		listed.release();
	}
	for (const row of rows) {
		const Kind = kinds.get(row.kind);
		if (Kind === undefined) continue;
		await syncProvider(root, Kind, row.thing, reported);
	}
}

/** Applies the rule to model provider thing `provider` of configurable kind `Kind`. */
async function syncProvider(
	root: Ctx<PiRoamPrincipal>,
	Kind: ConfigurableKind,
	provider: string,
	reported: Set<string>,
): Promise<void> {
	let ref: ProviderRef | undefined;
	try {
		ref = (await root.get(Kind.contract, { workspace: PI_WORKSPACE, thing: provider as never })) as unknown as ProviderRef;
		const models = await ref.models.watch(root);
		let rows: readonly ModelInfo[];
		try {
			rows = models.value.rows;
		} finally {
			await models.stop();
		}
		for (const info of rows) {
			const contextWindow = windowOf(info.model, info.contextWindow);
			if (contextWindow === info.contextWindow) continue;
			await ref.setOverride({ model: info.model, patch: { contextWindow } }, root);
		}
		reported.delete(provider);
	} catch (error) {
		if (!reported.has(provider)) {
			reported.add(provider);
			reportError("rowan.custom-context-window: setting a model context window", error, root);
		}
	} finally {
		ref?.release();
	}
}

/** Waits `ms` or until `signal` aborts, whichever comes first. */
function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
	return new Promise((resolve) => {
		if (signal?.aborted === true) {
			resolve();
			return;
		}
		const done = () => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", done);
			resolve();
		};
		const timer = setTimeout(done, ms);
		signal?.addEventListener("abort", done, { once: true });
	});
}
