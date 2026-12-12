import {
	AssistantMessageComponent,
	CustomMessageComponent,
	type ExtensionAPI,
	type Theme,
	ToolExecutionComponent,
	UserMessageComponent,
} from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { scriptTitle } from "./codemode/render.ts";
import { branch, callHeading, type CompactStatus, renderRows, toolHeading } from "./compact-tools.ts";
import { backgroundExpanded, backgroundLines, backgroundStatus, isBackground } from "./transcript/background.ts";
import { formatDuration, runningSeconds, workedForSeconds } from "./transcript/run-timer.ts";
import { isWorkTurn } from "./transcript/turns.ts";

/**
 * Collapse the work between two replies into one block.
 *
 * Tool calls, thinking and background notices share a block until a reply, user message or
 * unrelated component intervenes. Settling ends a timer, not a block. Ctrl+T toggles between
 * the last three activities with summed active time and the full sequence with each timer
 * in its original place. Click a header to toggle one block, or an activity for full output.
 */
export const MAX_ACTIVITY_LINES = 3;
type Member = AssistantMessageComponent | ToolExecutionComponent | CustomMessageComponent;
const DASH = "╌";
// Pi's spinner frames and speed, so the spinner looks the same as the working row it replaces.
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const SPINNER_INTERVAL_MS = 80;
const TICK_WIDGET = "grouped-activity-tick";

function plural(count: number, noun: string): string {
	return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

type MouseEvent = { type: string; button: string; y: number; height: number };
type MouseResult = { handled?: boolean } | undefined;

interface Block {
	/** The block's first component, which identifies it across frames. */
	key: object;
	collapsed: boolean;
	/** Header text, such as `5 earlier tool calls · 3 thinking blocks`. Blocks with nothing to hide have none. */
	header?: string;
	/** Collapsed blocks collect all their timers on their last member. */
	last: object;
	seconds: number;
	outputPad: number;
}

/** How the transcript draws one component of a work block. */
interface Role {
	block: Block;
	/** Draw the block's header line above this component. */
	header: boolean;
	/** One settlement, or the sum for a collapsed block. */
	footer?: string;
	/**
	 * `none`: nothing. `line`: the call or notice on one line.
	 * `thinking`: the message's own lines, then a blank line. `native`: the component's own lines.
	 */
	body: "none" | "line" | "thinking" | "native";
}

interface AssistantInternals {
	lastMessage?: { content: any[]; stopReason?: string };
	hideThinkingBlock: boolean;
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
	// A user message alone counts, so a run shows its time before the first reply arrives.
	return children.some((child) =>
		child instanceof AssistantMessageComponent || child instanceof ToolExecutionComponent ||
		child instanceof UserMessageComponent || isBackground(child)
	);
}

/** The worked-for entry that ends a finished run. */
function isWorkedFor(child: unknown): boolean {
	return workedForSeconds((child as { entry?: unknown } | undefined)?.entry) !== undefined;
}

/** Stands in for a block that has only the run time: no thinking and no tool calls. */
class FooterOnly {
	render(): string[] {
		return [];
	}
	invalidate(): void {}
}

const NO_LINES: readonly string[] = [];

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
	const paddedBelow = new WeakSet<object>();
	// Separate cache keys for block padding, so it does not evict the role's own cache.
	const paddingKeys = new WeakMap<object, object>();
	// Footer-only blocks, keyed by the run's worked-for entry, or by the transcript for the running run.
	const footerOnly = new WeakMap<object, FooterOnly>();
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

	function assignBlock(members: Member[], thinkingHidden: boolean): void {
		const key = members[0]!;
		const firstMessage = members.find((member) => member instanceof AssistantMessageComponent);
		const activities = members.filter((member) =>
			member instanceof ToolExecutionComponent ? !asTool(member).hideComponent : isBackground(member)
		);
		const thinkingBlocks = members.reduce(
			(count, member) => count + (member instanceof AssistantMessageComponent ? thinkingRunCount(member) : 0),
			0,
		);
		const collapsed = blockOverrides.get(key) ?? thinkingHidden;
		const hiddenCount = Math.max(0, activities.length - MAX_ACTIVITY_LINES);
		const counted = collapsed ? activities.slice(0, hiddenCount) : activities;
		const notices = counted.filter(isBackground);
		const tools = counted.length - notices.length;
		const checkins = notices.filter((notice) => backgroundStatus(notice) === "running").length;
		const returns = notices.length - checkins;
		const failures = notices.filter((notice) => backgroundStatus(notice) === "error").length;
		const earlier = collapsed ? "earlier " : "";
		const counts = [
			failures ? theme!.fg("error", `${failures} failed`) : "",
			tools ? plural(tools, earlier + "tool call") : "",
			returns ? plural(returns, earlier + "background return") : "",
			checkins ? plural(checkins, earlier + "check-in") : "",
			thinkingBlocks > 0 ? plural(thinkingBlocks, "thinking block") : "",
		].filter(Boolean);
		const block: Block = {
			key,
			last: members.at(-1)!,
			seconds: 0,
			collapsed,
			header: hiddenCount > 0 || thinkingBlocks > 0 ? counts.join(" · ") : undefined,
			outputPad: firstMessage ? asAssistant(firstMessage as AssistantMessageComponent).outputPad : 1,
		};

		const visible = new Set<Member>(activities.slice(hiddenCount));
		for (const member of members) {
			const header = member === key && block.header !== undefined;
			if (!collapsed) {
				const runs = member instanceof AssistantMessageComponent ? thinkingRunCount(member) : 0;
				if (runs > 0) showThinking(member as AssistantMessageComponent, runs);
				roles.set(member, { block, header, body: runs > 0 ? "thinking" : "native" });
				continue;
			}
			roles.set(member, { block, header, body: visible.has(member) ? "line" : "none" });
		}
	}

	/**
	 * Put a run's time on its last work block. Runs end at worked-for entries; the running run is
	 * everything after the last one. The block is the last one in the run if no reply follows it, else
	 * the last one before the run's last reply, back to the reply before. Without such a block, a
	 * footer-only block goes above the last reply, or at the end of the run if it has no reply.
	 * Returns where a footer-only block goes, if the run needs one.
	 */
	function placeFooter(
		children: readonly unknown[],
		start: number,
		end: number,
		seconds: number,
		live: boolean,
		key: object,
		outputPad: number,
		thinkingHidden: boolean,
	): { index: number; component: FooterOnly } | undefined {
		const isMember = (index: number) => roles.has(children[index] as object);
		const isReply = (index: number) => children[index] instanceof AssistantMessageComponent && !isMember(index);
		let lastWork = -1;
		let lastReply = -1;
		for (let index = end - 1; index >= start && (lastWork < 0 || lastReply < 0); index--) {
			if (lastWork < 0 && isMember(index)) lastWork = index;
			if (lastReply < 0 && isReply(index)) lastReply = index;
		}
		let target = lastWork > lastReply ? lastWork : -1;
		for (let index = lastReply - 1; target < 0 && lastReply >= 0 && index >= start && !isReply(index); index--) {
			if (isMember(index)) target = index;
		}
		if (target >= 0) {
			const role = roles.get(children[target] as object)!;
			const { block } = role;
			if (block.collapsed) {
				block.seconds += seconds;
				roles.get(block.last)!.footer = timerText(block.seconds, live);
			} else {
				role.footer = timerText(seconds, live);
			}
			return undefined;
		}
		let component = footerOnly.get(key);
		if (!component) footerOnly.set(key, (component = new FooterOnly()));
		const block: Block = { key: component, last: component, seconds, collapsed: thinkingHidden, outputPad };
		roles.set(component, { block, header: false, footer: timerText(seconds, live), body: "none" });
		return { index: lastReply >= 0 ? lastReply : end, component };
	}

	/** Assign roles to work-block components. Returns the components in drawing order. */
	function layout(container: object, children: readonly unknown[]): readonly unknown[] {
		for (const child of children) if (typeof child === "object" && child) roles.delete(child);
		if (!theme) return children;
		themeStamp = theme.fg("toolTitle", "x") + theme.fg("thinkingText", "x");

		const firstMessage = children.find((child) => child instanceof AssistantMessageComponent);
		const thinkingHidden = firstMessage
			? asAssistant(firstMessage as AssistantMessageComponent).hideThinkingBlock
			: lastThinkingHidden ?? true;
		if (lastThinkingHidden !== undefined && thinkingHidden !== lastThinkingHidden) blockOverrides = new WeakMap();
		lastThinkingHidden = thinkingHidden;

		let members: Member[] = [];
		const flush = () => {
			if (members.length > 0) assignBlock(members, thinkingHidden);
			members = [];
		};
		for (const child of children) {
			if (isWorkedFor(child)) continue; // A timer is not a conversation boundary.
			if (child instanceof ToolExecutionComponent || isBackground(child)) {
				members.push(child);
			} else if (child instanceof AssistantMessageComponent && isWorkTurn(asAssistant(child).lastMessage as never)) {
				members.push(child);
			} else {
				flush();
			}
		}
		flush();

		const outputPad = firstMessage ? asAssistant(firstMessage as AssistantMessageComponent).outputPad : 1;
		const inserts: { index: number; component: FooterOnly }[] = [];
		const place = (start: number, end: number, seconds: number, key: object, live = false) => {
			const insert = placeFooter(children, start, end, seconds, live, key, outputPad, thinkingHidden);
			if (insert) inserts.push(insert);
		};
		let start = 0;
		children.forEach((child, index) => {
			const seconds = workedForSeconds((child as { entry?: unknown }).entry);
			if (seconds === undefined) return;
			place(start, index, seconds, child as object);
			start = index + 1;
		});
		const running = runningSeconds();
		if (running !== undefined) place(start, children.length, running, container, true);
		if (inserts.length === 0) return children;

		const order: unknown[] = [];
		let next = 0;
		children.forEach((child, index) => {
			while (inserts[next]?.index === index) order.push(inserts[next++]!.component);
			order.push(child);
		});
		while (next < inserts.length) order.push(inserts[next++]!.component);
		return order;
	}

	function timerText(seconds: number, live: boolean): string {
		if (!live) return theme!.fg("dim", `Worked for ${formatDuration(seconds)}`);
		const frame = SPINNER_FRAMES[Math.floor(performance.now() / SPINNER_INTERVAL_MS) % SPINNER_FRAMES.length]!;
		return `${theme!.fg("accent", frame)} ${theme!.fg("dim", `Working for ${formatDuration(seconds)}`)}`;
	}

	/** `▸ ╌╌ 5 earlier tool calls · 3 thinking blocks ╌╌╌…`, filled with dashes to the full width. */
	function headerLines(block: Block, width: number): string[] {
		const arrow = block.collapsed ? "▸" : "▾";
		const lead = `${" ".repeat(block.outputPad)}${arrow} ${DASH.repeat(2)} `;
		// Keep at least a space and two dashes after the text; cut the text on narrow terminals.
		const room = Math.max(1, width - visibleWidth(lead) - 3);
		const text = truncateToWidth(block.header!, room, "…");
		const fill = Math.max(0, width - visibleWidth(lead) - visibleWidth(text) - 1);
		const line = " ".repeat(block.outputPad) + theme!.fg("muted", arrow) + " " +
			theme!.fg("dim", DASH.repeat(2)) + " " + theme!.fg("muted", theme!.italic(text)) + " " +
			theme!.fg("dim", DASH.repeat(fill));
		return [truncateToWidth(line, width, "")];
	}

	function renderRole(child: Member | FooterOnly, role: Role, width: number) {
		const prefix = role.header ? headerLines(role.block, width) : [];
		const suffix = role.footer ? [truncateToWidth(" ".repeat(role.block.outputPad) + role.footer, width, "")] : [];
		const key = `${width}|${themeStamp}|${role.body}|${prefix.join("\n")}|${suffix.join("\n")}`;
		if (role.body !== "none" && isBackground(child)) {
			const stamp = `${width}|${themeStamp}|${role.body}|${backgroundExpanded(child)}`;
			const lines = cachedLines(child, stamp, () => backgroundLines(child, role.block.collapsed, theme!, width));
			return compose(child, key, prefix, lines, suffix);
		}
		const tool = child instanceof ToolExecutionComponent ? asTool(child) : undefined;

		if (role.body === "native" || role.body === "thinking" || (role.body === "line" && tool?.expanded)) {
			const after = role.body === "thinking" ? ["", ...suffix] : suffix;
			return compose(child, key, prefix, child.render(width), after);
		}
		let body: string[] = [];
		if (role.body === "line" && tool) {
			const status = toolStatus(tool);
			const text = heading(child as ToolExecutionComponent);
			body = cachedLines(child, `${width}|${status}|${text}`, () =>
				renderRows([{ prefix: branch(theme!, "• ", status), content: text, truncate: true }], width));
		}
		return compose(child, key, prefix, body, suffix);
	}

	function toggleBlock(block: Block): MouseResult {
		blockOverrides.set(block.key, !block.collapsed);
		return { handled: true };
	}

	function handleRoleMouse(child: object, role: Role, event: MouseEvent): MouseResult {
		const top = (paddedAbove.has(child) ? 1 : 0) + (role.header ? 1 : 0);
		const bottom = (paddedBelow.has(child) ? 1 : 0) + (role.footer ? 1 : 0);
		const local = { ...event, y: event.y - top, height: event.height - top - bottom };
		if (event.y < top) {
			// The header and the blank line above it switch the block.
			return role.header && isLeftClick(event) ? toggleBlock(role.block) : undefined;
		}
		// The footer and the blank line below the block do nothing.
		if (local.y >= local.height) return undefined;
		const tool = child instanceof ToolExecutionComponent ? child : undefined;
		if (tool && (role.body === "native" || (role.body === "line" && asTool(tool).expanded))) {
			return tool.handleMouse(local as never);
		}
		if (!isLeftClick(event)) return undefined;
		if (isBackground(child)) {
			child.setExpanded(!backgroundExpanded(child));
			return { handled: true };
		}
		// One-line bodies end at their line; the blank line below the block does nothing.
		if (role.body === "line" && local.y > 0) return undefined;
		if (tool && role.body === "line") {
			tool.setExpanded(true);
			return { handled: true };
		}
		if (role.body === "thinking") return toggleBlock(role.block);
		return undefined;
	}

	/**
	 * Give each work block one blank line above and below, unless its lines already start or end
	 * with one. The block owns this padding, so its parts (header, tool calls) sit next to each other.
	 */
	function padBlocks(children: readonly object[], parts: (readonly string[])[]): void {
		const first = new Map<object, number>();
		const last = new Map<object, number>();
		children.forEach((child, index) => {
			paddedAbove.delete(child);
			paddedBelow.delete(child);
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
				if (below) paddedBelow.add(child);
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
			const children = layout(this, this.children) as any[];
			const parts = children.map((child): readonly string[] => {
				const role = roles.get(child);
				if (role) return renderRole(child, role, width);
				// The run's time shows in its work block instead.
				return isWorkedFor(child) ? NO_LINES : child.render(width);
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
			// Pi 0.99 (the locked test host) dispatches clicks on ordinary messages
			// through mouseLayout rather than childLines. Use the same grouped heights.
			if ("mouseLayout" in this) {
				this.mouseLayout = { width, children: children.map((component, i) => ({ component, height: parts[i]!.length })) };
			}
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

	// Redraws the transcript while the agent works, so the spinner and the time keep moving. Pi's
	// working row did this before; it is hidden now.
	let tui: { requestRender(): void } | undefined;
	let ticker: ReturnType<typeof setInterval> | undefined;
	const stopTicker = () => {
		if (ticker !== undefined) clearInterval(ticker);
		ticker = undefined;
	};

	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		theme = ctx.ui.theme;
		if (patches.length === 0) install();
		ctx.ui.setWorkingVisible(false);
		// Extensions get the TUI only through factories. This widget draws nothing below the editor,
		// which adds no lines there.
		ctx.ui.setWidget(TICK_WIDGET, (value) => {
			tui = value;
			return { render: () => [], invalidate() {} };
		}, { placement: "belowEditor" });
	});

	pi.on("agent_start", () => {
		if (patches.length === 0 || ticker !== undefined) return;
		ticker = setInterval(() => tui?.requestRender(), SPINNER_INTERVAL_MS);
	});

	pi.on("agent_settled", () => {
		stopTicker();
	});

	pi.on("session_shutdown", (_event, ctx) => {
		stopTicker();
		if (patches.length === 0) return;
		uninstall();
		theme = undefined;
		tui = undefined;
		if (ctx?.mode === "tui") {
			ctx.ui.setWidget(TICK_WIDGET, undefined, { placement: "belowEditor" });
			ctx.ui.setWorkingVisible(true);
		}
	});
}
