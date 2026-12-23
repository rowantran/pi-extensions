import { join } from "node:path";
import type { Api, Model } from "@earendil-works/pi-ai";
import { getAgentDir, type ExtensionAPI, type ExtensionContext, type SessionEntry } from "@earendil-works/pi-coding-agent";
import {
	excerptOf, FIRST_UPDATE_TURN, INSTRUCTIONS, normalizeTitle, readConfig as readConfigAt, type Said, textOf, titleContext,
} from "./session-name/title.ts";

export { INSTRUCTIONS, normalizeTitle, summaryText } from "./session-name/title.ts";

/**
 * Names a session after a run settles, then updates it after compaction and at
 * user turns 4, 8, 16, etc. It uses Pi's own session name, so /resume and
 * pi-remote ls show the result. A manual /name stops automatic updates.
 */

export const configPath = () => join(getAgentDir(), "auto-session-name.json");
export const readConfig = () => readConfigAt(configPath());
export const STATE_TYPE = "auto-session-name";

interface NameState {
	version: 1;
	paused: boolean;
	lastAutoTitle?: string;
	lastAutoNameId?: string;
	nextTurn: number;
	lastCompactionId?: string;
}

/** Names are session-wide, not branch-local, so ownership must be too. */
function savedState(entries: SessionEntry[]): NameState {
	const entry = entries.findLast((e) => e.type === "custom" && e.customType === STATE_TYPE);
	const data = entry?.type === "custom" ? entry.data as NameState | undefined : undefined;
	return data?.version === 1 && typeof data.paused === "boolean" && Number.isSafeInteger(data.nextTurn) && data.nextTurn >= FIRST_UPDATE_TURN
		? { ...data } : { version: 1, paused: false, nextTurn: FIRST_UPDATE_TURN };
}

/** The recent text of a branch of the CLI's session (see `excerptOf`). */
export function excerpt(branch: SessionEntry[], recentOnly = false, maxMessages?: number): string | undefined {
	return excerptOf(saidIn(branch), recentOnly, maxMessages);
}

function saidIn(branch: SessionEntry[]): Said[] {
	return branch.flatMap((entry) =>
		entry.type === "message" && (entry.message.role === "user" || entry.message.role === "assistant")
			? [{ role: entry.message.role, text: textOf(entry.message.content) }] : []);
}

function contextOf(branch: SessionEntry[], initial: boolean, afterCompaction: boolean): string | undefined {
	const compaction = branch.findLast((e) => e.type === "compaction");
	if (compaction?.type !== "compaction") return titleContext(saidIn(branch), undefined, initial, false);
	const keptIndex = branch.findIndex((e) => e.id === compaction.firstKeptEntryId);
	const kept = branch.slice(keptIndex >= 0 ? keptIndex : branch.indexOf(compaction) + 1);
	return titleContext(saidIn(branch), { summary: compaction.summary, kept: saidIn(kept) }, initial, afterCompaction);
}

/** The configured model, or the physical model that wrote the latest reply (this
 * also works when the session uses a virtual model such as model-switcher). */
function namingModel(ctx: ExtensionContext, branch: SessionEntry[], ref: string | undefined): Model<Api> {
	let model: Model<Api> | undefined;
	if (ref) {
		const slash = ref.indexOf("/");
		model = ctx.modelRegistry.find(ref.slice(0, slash), ref.slice(slash + 1));
		if (!model) throw new Error(`Naming model ${ref} is not installed`);
	} else {
		const reply = branch.findLast((entry) => entry.type === "message" && entry.message.role === "assistant");
		const message = reply?.type === "message" && reply.message.role === "assistant" ? reply.message : undefined;
		model = message && ctx.modelRegistry.find(message.provider, message.model);
		if (!model) throw new Error("Cannot find the model of the latest reply; set a naming model");
	}
	if (model.api === "pi-virtual") throw new Error(`Naming model ${model.provider}/${model.id} must be a physical model`);
	return model;
}

export default function autoSessionName(pi: ExtensionAPI) {
	let active: AbortController | undefined;
	let applyingName = false;
	let warned = false;
	const cancel = () => { active?.abort(); active = undefined; };
	const save = (state: NameState) => pi.appendEntry(STATE_TYPE, { ...state });

	function ownedState(ctx: ExtensionContext): NameState {
		const entries = ctx.sessionManager.getEntries();
		let state = savedState(entries);
		const nameEntry = entries.findLast((e) => e.type === "session_info");
		// A fork copies one path; it can retain state but omit the old name entry.
		if (!state.paused && !nameEntry && state.lastAutoNameId && !entries.some((e) => e.id === state.lastAutoNameId)) {
			state = { version: 1, paused: false, nextTurn: FIRST_UPDATE_TURN };
			save(state);
		}
		// The entry ID also detects /name with the same text or a cleared name.
		if (!state.paused && (pi.getSessionName() !== state.lastAutoTitle || nameEntry?.id !== state.lastAutoNameId)) {
			state.paused = true;
			save(state);
			cancel();
		}
		return state;
	}

	async function refresh(ctx: ExtensionContext) {
		if (active) return;
		let controller: AbortController | undefined;
		try {
			const state = ownedState(ctx);
			if (state.paused) return;
			const branch = ctx.sessionManager.getBranch();
			const entries = ctx.sessionManager.getEntries();
			const turns = branch.filter((e) => e.type === "message" && e.message.role === "user" && textOf(e.message.content).trim()).length;
			const compaction = branch.findLast((e) => e.type === "compaction");
			// File order prevents tree navigation from treating an older summary as new.
			const afterCompaction = compaction !== undefined && entries.findIndex((e) => e.id === compaction.id)
				> entries.findIndex((e) => e.id === state.lastCompactionId);
			if (state.lastAutoTitle && !afterCompaction && turns < state.nextTurn) return;
			const conversation = contextOf(branch, !state.lastAutoTitle, afterCompaction);
			if (!conversation) return;
			const sessionId = ctx.sessionManager.getSessionId();
			const previousName = pi.getSessionName();
			controller = active = new AbortController();
			const config = readConfig();
			if (!config.enabled) return;
			// Consume each scheduled check even on failure: do not retry every turn.
			while (state.nextTurn <= turns) state.nextTurn *= 2;
			state.lastCompactionId = entries.findLast((e) => e.type === "compaction")?.id;
			save(state);
			const model = namingModel(ctx, branch, config.model);
			const response = await ctx.modelRegistry.complete(model, {
				systemPrompt: INSTRUCTIONS,
				messages: [{ role: "user", content: [{ type: "text", text: conversation }], timestamp: Date.now() }],
			}, { signal: controller.signal, cacheRetention: "none" });
			if (response.stopReason === "error" || response.stopReason === "aborted") throw new Error(response.errorMessage ?? `Naming request ${response.stopReason}`);
			const name = normalizeTitle(textOf(response.content));
			if (!name) throw new Error("Naming model did not return a usable title");
			// A manual name, session switch, tree navigation, or shutdown wins.
			if (controller.signal.aborted || ctx.sessionManager.getSessionId() !== sessionId
				|| pi.getSessionName() !== previousName || ownedState(ctx).paused) return;
			if (name !== previousName) {
				applyingName = true;
				try { pi.setSessionName(name); } finally { applyingName = false; }
			}
			state.lastAutoTitle = name;
			state.lastAutoNameId = ctx.sessionManager.getEntries().findLast((e) => e.type === "session_info")?.id;
			save(state);
		} catch (error) {
			// Warn once per process. Unnamed sessions retry; named ones wait for the next check.
			if (!controller?.signal.aborted && !warned && ctx.hasUI) {
				warned = true;
				ctx.ui.notify(`Automatic session naming failed: ${error instanceof Error ? error.message : String(error)}`, "warning");
			}
		} finally {
			if (active === controller) active = undefined;
		}
	}

	// Do not delay idle notifications, new prompts, or compaction completion.
	pi.on("agent_settled", (_event, ctx) => { void refresh(ctx); });
	pi.on("session_compact", (event, ctx) => {
		// Automatic compaction may retry or continue the run. Name only once it settles.
		if (event.reason === "manual" && !event.willRetry) void refresh(ctx);
	});
	pi.on("session_info_changed", (_event, ctx) => {
		// Our synchronous setter emits this event too; delayed notifications use saved IDs.
		if (!applyingName) ownedState(ctx);
	});
	pi.on("session_start", (_event, ctx) => { cancel(); ownedState(ctx); });
	pi.on("session_before_switch", cancel);
	pi.on("session_before_fork", cancel);
	pi.on("session_before_tree", cancel);
	pi.on("session_tree", cancel);
	pi.on("session_shutdown", cancel);
}
