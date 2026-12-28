// Titles a session from its conversation, on its worker, as the CLI's `auto-session-name.ts` does and with its config
// file. It starts as a run of the main conversation ends and holds nothing up. A name someone chose is never replaced.

import { homedir } from "node:os";
import { join } from "node:path";
import {
	type Api,
	BACKGROUND_CONTEXT,
	contribute,
	type Ctx,
	type FacetHost,
	type Model,
	type PiRoamPrincipal,
	PluginError,
	reportError,
	until,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationId, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { type ModelId, ModelProvider, type RequestAuth, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	AssistantEntry,
	CompactionEntry,
	type ConversationId,
	defineDoc,
	defineExtension,
	type EntryRecord,
	GenerationTask,
	hook,
	type Models,
	normalizeContext,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	HeldThings,
	type InterfaceHeld,
	interfaceSlot,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { INSTRUCTIONS, normalizeTitle, readConfig, type Said, textOf, titleContext } from "../../session-name/title.ts";
import { autoSessionRenamePlugin } from "./plugin.ts";
import { checked, isAutomatic, isDue, type Naming, UNNAMED } from "./session-naming.ts";

/** The CLI's own file, so one setting holds for both. */
const CONFIG = join(homedir(), ".pi/agent/auto-session-name.json");

/** How long one title may take. */
const TITLE_MS = 60_000;

/** How many entries one read takes. */
const PAGE = 200;

/** A fork is a conversation of its own and starts unnamed. */
const NamingDoc = defineDoc<Naming>({
	kind: autoSessionRenamePlugin.id("session-naming"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ ...UNNAMED }),
	checkpointWhen: () => true,
});

/** Asks the naming model `prompt`: the configured one, or the conversation's own. */
type Ask = (prompt: string, model: string | undefined, models: Models, ctx: Ctx<PiRoamPrincipal>) => Promise<string>;

export function serveSessionNaming(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, autoSessionRenamePlugin.id("session-naming"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const harness = self.registry(SessionHarness);
		const settings = self.registry(SessionSettings);
		const held = self.registry(HeldThings);
		const code = self.registry(ModelProviderCode);
		let naming = false;

		const ask: Ask = async (prompt, ref, models, ctx) => {
			const context = {
				systemPrompt: INSTRUCTIONS,
				messages: [{ role: "user" as const, content: prompt, timestamp: Date.now() }],
			};
			const options = { signal: ctx.abortSignal, cacheRetention: "none" as const };
			const sessionModel = async (): Promise<string> => {
				const main = settings.value?.known === true ? settings.value.main : undefined;
				const conversation = main && (await harness.value?.durable.conversation(conversationId(main), ctx));
				const own = conversation && (await conversation.agent(ctx)).model;
				const model = own && models.getModel(own.provider, own.modelId);
				if (!model) throw new Error("the session has no model");
				return answerOf(await models.completeSimple(model, context, options));
			};
			if (ref === undefined) return sessionModel();
			const slash = ref.indexOf("/");
			const modelId = ref.slice(slash + 1) as ModelId;
			const slot = interfaceSlot(ModelProvider.name, "providers");
			// The slot holds the things held as this interface.
			const providers = (held.value?.things.get(slot) ?? []) as readonly unknown[] as readonly InterfaceHeld<
				typeof ModelProvider
			>[];
			const provider = providers.findLast(({ ref: { info } }) => info.value.providerType === ref.slice(0, slash));
			const requests = provider && code.value.get(provider.kind)?.value;
			const authorize = provider?.ref.authorize;
			// A configured provider needs its model's definition revision to authorize a request, which the worker API
			// does not give plugins. Use a session model that is already loaded, or fall back to the conversation's own.
			if (provider === undefined || authorize === undefined || requests === undefined) return sessionModel();
			const inUse = models.getModel(provider.thing, modelId);
			if (inUse !== undefined) return answerOf(await models.completeSimple(inUse, context, options));
			let granted: RequestAuth;
			try {
				granted = await authorize({}, ctx);
			} catch (error) {
				if (error instanceof PluginError && error.code === "pi.providers.needs-model") return sessionModel();
				throw error;
			}
			const { auth, env } = granted;
			const offered = withTicks(
				await ctx.get(SessionModels, { workspace: runtime.value.session, agents: "own" }),
				"worker",
			);
			if (offered === undefined) throw new Error("the session's models are not readable here");
			// Until then every model is refused as not offered.
			await until(offered.complete, (complete) => complete, ctx);
			const model = (await offered.definition({ provider: provider.thing, model: modelId }, ctx)) as Model<Api>;
			const made = await requests.load();
			return answerOf(
				await made
					.streamSimple({ ...model, provider: made.id, baseUrl: auth.baseUrl ?? model.baseUrl }, normalizeContext(context), {
						...options,
						apiKey: auth.apiKey,
						headers: auth.headers,
						env,
					})
					.result(),
			);
		};

		self.contribute(HarnessPlugins, [
			defineExtension({
				name: autoSessionRenamePlugin.id("session-naming"),
				hooks: [
					hook(GenerationTask, {
						onRunEnd: async (_end, api) => {
							const open = harness.value;
							const main = settings.value?.known === true ? settings.value.main : undefined;
							if (naming || open === undefined || main === undefined || conversationId(main) !== api.conversationId)
								return;
							naming = true;
							try {
								await runtime.value.host.root(
									(ctx) => nameSession(open, api.conversationId, api.models, ask, ctx),
									withAbortSignal(AbortSignal.timeout(TITLE_MS), BACKGROUND_CONTEXT),
								);
							} catch (error) {
								if (!open.closing) reportError("rowan.auto-session-rename: naming a session", error, BACKGROUND_CONTEXT);
							} finally {
								naming = false;
							}
						},
					}),
				],
			}),
		]);
	});
}

async function nameSession(
	open: OpenHarness,
	id: ConversationId,
	models: Models,
	ask: Ask,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const here = open.objects?.here;
	if (here === undefined) return;
	const config = readConfig(CONFIG);
	if (!config.enabled) return;
	const naming = (await open.durable.snapshot(NamingDoc, id, ctx)) ?? UNNAMED;
	const before = here.info.value.name;
	if (naming.title !== "" && before !== naming.title) return;
	const { said, first, turns, compaction } = await readConversation(open, id, ctx);
	if (!isAutomatic(before, naming, first) || !isDue(naming, turns, compaction?.id ?? 0)) return;
	const prompt = titleContext(said, compaction, naming.title === "", (compaction?.id ?? 0) > naming.compaction);
	if (prompt === undefined) return;

	const next = checked(naming, turns, compaction?.id ?? 0);
	await save(open, id, next, ctx);
	const title = normalizeTitle(await ask(prompt, config.model, models, ctx));
	if (title === undefined) throw new Error("the naming model gave no usable title");
	// Someone renamed it meanwhile.
	if (here.info.value.name !== before) return;
	if (title !== before) {
		const rename = withTicks(here, "rename");
		if (rename === undefined) return;
		await rename.setName({ name: title }, ctx);
	}
	await save(open, id, { ...next, title }, ctx);
}

async function save(open: OpenHarness, id: ConversationId, naming: Naming, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	await open.durable.commit(async (tx) => {
		Object.assign(await tx.doc(NamingDoc, id), naming);
	}, ctx);
}

/** What was said in a conversation, its first message as sent, its user turns, and its latest compaction. */
async function readConversation(open: OpenHarness, id: ConversationId, ctx: Ctx<PiRoamPrincipal>) {
	// Durable never removes a conversation.
	const conversation = (await open.durable.conversation(id, ctx))!;
	const lines: (Said & { readonly id: number })[] = [];
	let first: string | undefined;
	let latest: { readonly id: number; readonly from: number; readonly summary: string } | undefined;
	let cursor: Parameters<typeof conversation.entries>[2];
	do {
		const page = await conversation.entries({ order: "ascending" }, PAGE, cursor, ctx);
		for (const entry of page.items) {
			const content = entry.model?.[0]?.content;
			if (CompactionEntry.is(entry)) {
				latest = { id: entry.id, from: entry.head ?? entry.id, summary: textOf(content) };
			} else if (AssistantEntry.is(entry)) {
				lines.push({ id: entry.id, role: "assistant", text: textOf(content) });
			} else {
				const text = inputText(entry);
				if (text === undefined) continue;
				first ??= text;
				lines.push({ id: entry.id, role: "user", text });
			}
		}
		cursor = page.next;
	} while (cursor !== undefined);
	return {
		said: lines,
		first: first ?? "",
		turns: lines.filter(({ role, text }) => role === "user" && text.trim() !== "").length,
		compaction: latest && { ...latest, kept: lines.filter((line) => line.id >= latest.from) },
	};
}

/** What an input said, without its sender block and expanded mentions; none for this session's own agents' messages. */
function inputText(entry: EntryRecord): string | undefined {
	const author = inputAuthor(entry);
	if (author === undefined || author.kind === "subagent" || author.kind === "conversation") return undefined;
	const content = entry.model?.[0]?.content;
	return Array.isArray(content) ? textOf(saidParts<unknown>(content, entry)) : "";
}

function answerOf(message: {
	readonly stopReason: string;
	readonly errorMessage?: string;
	readonly content: unknown;
}): string {
	if (message.stopReason === "error" || message.stopReason === "aborted")
		throw new Error(message.errorMessage ?? `the naming request ended: ${message.stopReason}`);
	return textOf(message.content);
}
