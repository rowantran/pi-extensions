import {
	AssistantMessageComponent,
	type ExtensionAPI,
	type Theme,
	ToolExecutionComponent,
} from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { scriptTitle } from "./codemode/render.ts";
import { branch, callHeading, type CompactStatus, renderRows, toolHeading } from "./compact-tools.ts";
import { isWorkTurn } from "./transcript/turns.ts";

/**
 * Collapse the work between two replies into one block.
 *
 * A work block is a run of work turns (assistant messages with thinking and tool calls but no reply
 * text) and their tool calls. Ctrl+T, which hides Pi's thinking, switches every work block:
 *
 * - Collapsed (thinking hidden): one `Thinking...` line, then `(+ N more)` and the last
 *   MAX_TOOL_LINES tool calls, one line each.
 *
 * Each block has one blank line above and below it, and none between its own lines.
 * - Expanded (thinking shown): the thinking text and the tool calls in their original order, with
 *   the usual short tool results.
 *
 * Clicking the thinking part of a block switches only that block. Ctrl+O and clicks on a tool call
 * show full tool output as usual. In a collapsed block, only the shown calls can expand.
 */
export const MAX_TOOL_LINES = 3;

type MouseEvent = { type: string; button: string; y: number; height: number };
type MouseResult = { handled?: boolean } | undefined;

interface Block {
	/** The block's first component, which identifies it across frames. */
	key: object;
	collapsed: boolean;
	label?: string;
	outputPad: number;
}

/** How the transcript draws one component of a work block. */
interface Role {
	block: Block;
	/** Draw the block's `Thinking...` line above this component. */
	label: boolean;
	/**
	 * `none`: nothing. `line`: the tool call on one line. `more`: the `(+ N more)` line.
	 * `thinking`: the message's own lines, then a blank line. `native`: the component's own lines.
	 */
	body: "none" | "line" | "more" | "thinking" | "native";
	hiddenCount?: number;
}

interface AssistantInternals {
	lastMessage?: { content: any[]; stopReason?: string };
	hideThinkingBlock: boolean;
	hiddenThinkingLabel: string;
	outputPad: number;
	isStreaming: boolean;
	thinkingVisibilityOverrides: Map<number, boolean>;
	updateContent(message: unknown, isStreaming?: boolean): void;
}

interface ToolInternals {
	toolName: string;
	args: unknown;
	expanded: boolean;
	isPartial: boolean;
	hideComponent: boolean;
	result?: { isError?: boolean; content?: { type: string; text?: string }[] };
}

type AnyFn = (this: any, ...args: any[]) => any;

interface Patch {
	target: any;
	key: string;
	hadOwn: boolean;
	original: AnyFn | undefined;
	replacement: AnyFn;
}

function asAssistant(component: AssistantMessageComponent): AssistantInternals {
	return component as unknown as AssistantInternals;
}

function asTool(component: ToolExecutionComponent): ToolInternals {
	return component as unknown as ToolInternals;
}

function isLeftClick(event: MouseEvent): boolean {
	return event.type === "click" && event.button === "left";
}

/** Count thinking runs the same way AssistantMessageComponent does when it assigns visibility overrides. */
function thinkingRunCount(component: AssistantMessageComponent): number {
	const content = asAssistant(component).lastMessage?.content ?? [];
	let runs = 0;
	for (let index = 0; index < content.length; index++) {
		if (content[index]?.type !== "thinking") continue;
		let nonEmpty = false;
		for (; index < content.length && content[index]?.type === "thinking"; index++) {
			if (String(content[index].thinking ?? "").trim()) nonEmpty = true;
		}
		index--;
		if (nonEmpty) runs++;
	}
	return runs;
}

/** Make the message draw its thinking text, also when Ctrl+T hides thinking everywhere else. */
function showThinking(component: AssistantMessageComponent, runs: number): void {
	const internals = asAssistant(component);
	let changed = false;
	for (let index = 0; index < runs; index++) {
		if (internals.thinkingVisibilityOverrides.get(index) ?? internals.hideThinkingBlock) {
			internals.thinkingVisibilityOverrides.set(index, false);
			changed = true;
		}
	}
	if (changed && internals.lastMessage) internals.updateContent(internals.lastMessage, internals.isStreaming);
}

function hasText(line: string | undefined): boolean {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: strip terminal escapes before checking for text
	return !!line && line.replace(/\x1b\[[0-9;:]*[A-Za-z]|\x1b\][^\x07]*\x07/g, "").trim().length > 0;
}

function toolStatus(tool: ToolInternals): CompactStatus {
	if (!tool.result || tool.isPartial) return "running";
	if (tool.result.isError) return "error";
	const first = tool.result.content?.find((block) => block.type === "text")?.text ?? "";
	return /^(error|failed|access denied)\b/i.test(first.trim()) ? "error" : "success";
}

function sameLines(a: readonly string[], b: readonly string[]): boolean {
	return a === b || (a.length === b.length && a.every((line, index) => line === b[index]));
}

function isTranscript(container: any): boolean {
	if (container instanceof AssistantMessageComponent || container instanceof ToolExecutionComponent) return false;
	const children: unknown[] = container.children ?? [];
	return children.some((child) => child instanceof AssistantMessageComponent || child instanceof ToolExecutionComponent);
}

export default function groupedActivity(pi: ExtensionAPI): void {
	let theme: Theme | undefined;
	let patches: Patch[] = [];

	const roles = new WeakMap<object, Role>();
	// Blocks switched by a click, keyed by their first component. Ctrl+T clears them, as it clears
	// Pi's per-message thinking overrides.
	let blockOverrides = new WeakMap<object, boolean>();
	let lastThinkingHidden: boolean | undefined;
	const headingCache = new WeakMap<object, { args: unknown; stamp: string; heading: string }>();
	const lineCache = new WeakMap<object, { key: string; lines: string[] }>();
	const composeCache = new WeakMap<object, { key: string; body: readonly string[]; lines: readonly string[] }>();
	// Components that carry the blank line above their block.
	const paddedAbove = new WeakSet<object>();
	// Separate cache keys for block padding, so it does not evict the role's own cache.
	const paddingKeys = new WeakMap<object, object>();
	let themeStamp = "";

	function heading(component: ToolExecutionComponent): string {
		const tool = asTool(component);
		const cached = headingCache.get(component);
		if (cached && cached.args === tool.args && cached.stamp === themeStamp) return cached.heading;
		const args = tool.args as { code?: unknown } | undefined;
		const value = tool.toolName === "codemode"
			? toolHeading(theme!, "Codemode", scriptTitle(typeof args?.code === "string" ? args.code : ""))
			: callHeading(theme!, tool.toolName, tool.args);
		headingCache.set(component, { args: tool.args, stamp: themeStamp, heading: value });
		return value;
	}

	function cachedLines(component: object, key: string, build: () => string[]): string[] {
		const cached = lineCache.get(component);
		if (cached?.key === key) return cached.lines;
		const lines = build();
		lineCache.set(component, { key, lines });
		return lines;
	}

	/** Prefix and suffix around body lines. Reuses the array while nothing changed. */
	function compose(component: object, key: string, prefix: string[], body: readonly string[], suffix: string[]) {
		if (prefix.length === 0 && suffix.length === 0) return body;
		const cached = composeCache.get(component);
		if (cached?.key === key && cached.body === body) return cached.lines;
		const lines = [...prefix, ...body, ...suffix];
		composeCache.set(component, { key, body, lines });
		return lines;
	}

	function assignBlock(members: (AssistantMessageComponent | ToolExecutionComponent)[], thinkingHidden: boolean): void {
		const key = members[0]!;
		const thinker = members.find(
			(member): member is AssistantMessageComponent =>
				member instanceof AssistantMessageComponent && thinkingRunCount(member) > 0,
		);
		const labelText = thinker ? asAssistant(thinker).hiddenThinkingLabel : "";
		const block: Block = {
			key,
			collapsed: blockOverrides.get(key) ?? thinkingHidden,
			label: labelText.trim() ? labelText : undefined,
			outputPad: thinker ? asAssistant(thinker).outputPad : 1,
		};

		if (!block.collapsed) {
			for (const member of members) {
				if (member instanceof AssistantMessageComponent) {
					const runs = thinkingRunCount(member);
					if (runs > 0) showThinking(member, runs);
					roles.set(member, { block, label: false, body: runs > 0 ? "thinking" : "native" });
				} else {
					roles.set(member, { block, label: false, body: "native" });
				}
			}
			return;
		}

		// Show the last MAX_TOOL_LINES calls so the newest stay in view while the agent works. The first
		// hidden call draws the `(+ N more)` line in its place.
		const tools = members.filter(
			(member): member is ToolExecutionComponent =>
				member instanceof ToolExecutionComponent && !asTool(member).hideComponent,
		);
		const hiddenCount = Math.max(0, tools.length - MAX_TOOL_LINES);
		for (const member of members) {
			const label = member === key && block.label !== undefined;
			const index = member instanceof ToolExecutionComponent ? tools.indexOf(member) : -1;
			const body = index < 0 ? "none" : index >= hiddenCount ? "line" : index === 0 ? "more" : "none";
			roles.set(member, { block, label, body, hiddenCount });
		}
	}

	function layout(children: readonly unknown[]): void {
		for (const child of children) if (typeof child === "object" && child) roles.delete(child);
		if (!theme) return;
		themeStamp = theme.fg("toolTitle", "x") + theme.fg("thinkingText", "x");

		const firstMessage = children.find((child) => child instanceof AssistantMessageComponent);
		const thinkingHidden = firstMessage
			? asAssistant(firstMessage as AssistantMessageComponent).hideThinkingBlock
			: lastThinkingHidden ?? true;
		if (lastThinkingHidden !== undefined && thinkingHidden !== lastThinkingHidden) blockOverrides = new WeakMap();
		lastThinkingHidden = thinkingHidden;

		let members: (AssistantMessageComponent | ToolExecutionComponent)[] = [];
		const flush = () => {
			if (members.length > 0) assignBlock(members, thinkingHidden);
			members = [];
		};
		for (const child of children) {
			if (child instanceof ToolExecutionComponent) {
				members.push(child);
			} else if (child instanceof AssistantMessageComponent && isWorkTurn(asAssistant(child).lastMessage as never)) {
				members.push(child);
			} else {
				flush();
			}
		}
		flush();
	}

	function labelLines(block: Block, width: number): string[] {
		const text = " ".repeat(block.outputPad) + theme!.italic(theme!.fg("thinkingText", block.label!));
		return [truncateToWidth(text, width, "…")];
	}

	function renderRole(child: AssistantMessageComponent | ToolExecutionComponent, role: Role, width: number) {
		const prefix = role.label ? labelLines(role.block, width) : [];
		const key = `${width}|${themeStamp}|${role.body}|${prefix.join("\n")}`;
		const tool = child instanceof ToolExecutionComponent ? asTool(child) : undefined;

		if (role.body === "native" || role.body === "thinking" || (role.body === "line" && tool?.expanded)) {
			return compose(child, key, prefix, child.render(width), role.body === "thinking" ? [""] : []);
		}
		let body: string[] = [];
		if (role.body === "line" && tool) {
			const status = toolStatus(tool);
			const text = heading(child as ToolExecutionComponent);
			body = cachedLines(child, `${width}|${status}|${text}`, () =>
				renderRows([{ prefix: branch(theme!, "• ", status), content: text, truncate: true }], width));
		} else if (role.body === "more") {
			const count = role.hiddenCount;
			body = cachedLines(child, `${width}|${themeStamp}|more|${count}`, () =>
				renderRows([{ prefix: "  ", content: theme!.fg("muted", `(+ ${count} more)`), truncate: true }], width));
		}
		return compose(child, key, prefix, body, []);
	}

	function toggleBlock(block: Block): MouseResult {
		blockOverrides.set(block.key, !block.collapsed);
		return { handled: true };
	}

	function handleRoleMouse(child: object, role: Role, event: MouseEvent): MouseResult {
		const top = (paddedAbove.has(child) ? 1 : 0) + (role.label ? 1 : 0);
		const local = { ...event, y: event.y - top, height: event.height - top };
		if (event.y < top) {
			// The `Thinking...` line and the blank line above it switch the block.
			return role.label && isLeftClick(event) ? toggleBlock(role.block) : undefined;
		}
		const tool = child instanceof ToolExecutionComponent ? child : undefined;
		if (tool && (role.body === "native" || (role.body === "line" && asTool(tool).expanded))) {
			return tool.handleMouse(local as never);
		}
		if (!isLeftClick(event)) return undefined;
		// One-line bodies end at their line; the blank line below the block does nothing.
		if ((role.body === "line" || role.body === "more") && local.y > 0) return undefined;
		if (tool && role.body === "line") {
			tool.setExpanded(true);
			return { handled: true };
		}
		if (role.body === "more" || role.body === "thinking") return toggleBlock(role.block);
		return undefined;
	}

	/**
	 * Give each work block one blank line above and below, unless its lines already start or end
	 * with one. The block owns this padding, so its parts (label, tool calls) sit next to each other.
	 */
	function padBlocks(children: readonly object[], parts: (readonly string[])[]): void {
		const first = new Map<object, number>();
		const last = new Map<object, number>();
		children.forEach((child, index) => {
			paddedAbove.delete(child);
			const role = roles.get(child);
			if (!role || parts[index]!.length === 0) return;
			if (!first.has(role.block.key)) first.set(role.block.key, index);
			last.set(role.block.key, index);
		});
		for (const [block, start] of first) {
			const end = last.get(block)!;
			for (const index of new Set([start, end])) {
				const child = children[index]!;
				const part = parts[index]!;
				const above = index === start && hasText(part[0]);
				const below = index === end && hasText(part[part.length - 1]);
				if (!above && !below) continue;
				let key = paddingKeys.get(child);
				if (!key) paddingKeys.set(child, (key = {}));
				parts[index] = compose(key, `${above}|${below}`, above ? [""] : [], part, below ? [""] : []);
				if (above) paddedAbove.add(child);
			}
		}
	}

	function install(): void {
		// Patch only the transcript container. assistant-background wraps the message renderers, and
		// separate wrappers on the same methods would break its restore on shutdown.
		const containerPrototype = Object.getPrototypeOf(AssistantMessageComponent.prototype);

		const patch = (target: any, key: string, make: (original: AnyFn) => AnyFn) => {
			const original = target[key] as AnyFn;
			const replacement = make(original);
			patches.push({ target, key, hadOwn: Object.hasOwn(target, key), original, replacement });
			target[key] = replacement;
		};

		// Same output cache as Container.render, with role lines in place of the children's own lines.
		// Container.handleMouse reads `childLines`, so rows keep matching the components drawn on them.
		patch(containerPrototype, "render", (original) => function (this: any, width: number) {
			if (!isTranscript(this)) return original.call(this, width);
			const children = this.children as any[];
			layout(children);
			const parts = children.map((child): readonly string[] => {
				const role = roles.get(child);
				return role ? renderRole(child, role, width) : child.render(width);
			});
			padBlocks(children, parts);
			const previous = this.childLines;
			if (
				previous?.width === width && previous.children.length === children.length &&
				children.every((child, index) => child === previous.children[index] && sameLines(parts[index]!, previous.parts[index]))
			) {
				return previous.lines;
			}
			const lines: string[] = [];
			for (const part of parts) for (const line of part) lines.push(line);
			this.childLines = { width, children: [...children], parts, lines };
			return lines;
		});

		patch(containerPrototype, "handleMouse", (original) => function (this: any, event: MouseEvent) {
			const layoutLines = this.childLines;
			if (!layoutLines || !isTranscript(this) || event.y < 0 || event.y >= event.height) {
				return original.call(this, event);
			}
			let top = 0;
			for (let index = 0; index < layoutLines.children.length; index++) {
				const height = layoutLines.parts[index].length;
				if (event.y >= top && event.y < top + height) {
					const child = layoutLines.children[index];
					const role = roles.get(child);
					if (!role) break;
					return handleRoleMouse(child, role, { ...event, y: event.y - top, height });
				}
				top += height;
			}
			return original.call(this, event);
		});
	}

	function uninstall(): void {
		for (const entry of patches.reverse()) {
			// Leave a method that another extension replaced later in place.
			if (entry.target[entry.key] !== entry.replacement) continue;
			if (entry.hadOwn) entry.target[entry.key] = entry.original;
			else delete entry.target[entry.key];
		}
		patches = [];
	}

	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		theme = ctx.ui.theme;
		if (patches.length === 0) install();
	});

	pi.on("session_shutdown", () => {
		if (patches.length === 0) return;
		uninstall();
		theme = undefined;
	});
}
