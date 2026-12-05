import {
	AssistantMessageComponent,
	type ExtensionAPI,
	type Theme,
	ToolExecutionComponent,
} from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { scriptTitle } from "./codemode/render.ts";
import { branch, callHeading, type CompactStatus, renderRows, toolHeading } from "./compact-tools.ts";
import { assistantBackgroundActive } from "./assistant-background.ts";

/**
 * Group an agent's work between replies into one compact block.
 *
 * While tool output is collapsed (Ctrl+O off), each run of assistant turns that have no reply text
 * renders as one `Thinking...` line followed by one line per tool call. Only the last
 * MAX_TOOL_LINES calls show; a `(+ N more)` line above them stands for the earlier calls. Ctrl+T shows the thinking
 * text in its original order between the tool calls. Ctrl+O restores Pi's normal transcript.
 *
 * Ctrl+O no longer shows the full tool output. Click a tool call to show or hide its full output.
 * Click `Thinking...` to show the thinking of that run, or `(+ N more)` to show all of its calls.
 */
export const MAX_TOOL_LINES = 3;

type MouseEvent = { type: string; button: string; y: number; height: number };
type MouseResult = { handled?: boolean } | undefined;

interface ThinkingLabel {
	text: string;
	reveal(): void;
}

/** How the patched renderers draw one transcript component. Components without a role render normally. */
interface Role {
	/** `tool`: one line. `more`: the `(+ N more)` line. `hidden`: nothing. */
	kind: "tool" | "more" | "hidden";
	/** A `Thinking...` line drawn above the component's own lines. */
	label?: ThinkingLabel;
	hiddenCount?: number;
	/** The first component of the run, which identifies it. */
	run: object;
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
		let hasText = false;
		for (; index < content.length && content[index]?.type === "thinking"; index++) {
			if (String(content[index].thinking ?? "").trim()) hasText = true;
		}
		index--;
		if (hasText) runs++;
	}
	return runs;
}

function allThinkingHidden(component: AssistantMessageComponent, runs: number): boolean {
	const internals = asAssistant(component);
	for (let index = 0; index < runs; index++) {
		if (!(internals.thinkingVisibilityOverrides.get(index) ?? internals.hideThinkingBlock)) return false;
	}
	return true;
}

function revealThinking(component: AssistantMessageComponent): void {
	const internals = asAssistant(component);
	const runs = thinkingRunCount(component);
	for (let index = 0; index < runs; index++) internals.thinkingVisibilityOverrides.set(index, false);
	if (internals.lastMessage) internals.updateContent(internals.lastMessage, internals.isStreaming);
}

/**
 * True for assistant turns that only think and call tools. Turns with reply text or an error that
 * the message itself displays end a run and render normally.
 */
function isActivityTurn(component: AssistantMessageComponent): boolean {
	const message = asAssistant(component).lastMessage;
	if (!message) return true;
	if (message.content.some((block) => block.type === "text" && String(block.text ?? "").trim())) return false;
	if (message.stopReason === "length") return false;
	const hasToolCalls = message.content.some((block) => block.type === "toolCall");
	return hasToolCalls || (message.stopReason !== "aborted" && message.stopReason !== "error");
}

function hasText(line: string): boolean {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: strip terminal escapes before checking for text
	return line.replace(/\x1b\[[0-9;:]*[A-Za-z]|\x1b\][^\x07]*\x07/g, "").trim().length > 0;
}

function toolStatus(tool: ToolInternals): CompactStatus {
	if (!tool.result || tool.isPartial) return "running";
	if (tool.result.isError) return "error";
	const first = tool.result.content?.find((block) => block.type === "text")?.text ?? "";
	return /^(error|failed|access denied)\b/i.test(first.trim()) ? "error" : "success";
}

export default function groupedActivity(pi: ExtensionAPI): void {
	let theme: Theme | undefined;
	let toolsExpanded = (): boolean => false;
	let patches: Patch[] = [];
	let setExpanded: AnyFn = () => undefined;

	const roles = new WeakMap<object, Role>();
	const runsShowingAllTools = new WeakSet<object>();
	const fullOutput = new WeakSet<object>();
	const headingCache = new WeakMap<object, { args: unknown; stamp: string; heading: string }>();
	const lineCache = new WeakMap<object, { key: string; lines: string[] }>();
	const spaced = new WeakSet<object>();
	const spacedCache = new WeakMap<object, { source: readonly string[]; lines: string[] }>();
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

	function labelLine(text: string, width: number, outputPad: number): string {
		const line = truncateToWidth(
			" ".repeat(outputPad) + theme!.italic(theme!.fg("thinkingText", text)),
			width,
			"…",
		);
		if (!assistantBackgroundActive()) return line;
		return theme!.bg("customMessageBg", line + " ".repeat(Math.max(0, width - visibleWidth(line))));
	}

	function cachedLines(component: object, key: string, build: () => string[]): string[] {
		const cached = lineCache.get(component);
		if (cached?.key === key) return cached.lines;
		const lines = build();
		lineCache.set(component, { key, lines });
		return lines;
	}

	function labelFor(member: AssistantMessageComponent, reveal: () => void): ThinkingLabel | undefined {
		const text = asAssistant(member).hiddenThinkingLabel;
		return text.trim() ? { text, reveal } : undefined;
	}

	/**
	 * Give the last MAX_TOOL_LINES tools in a segment one line each, so the newest calls stay in view
	 * while the agent works. One `(+ N more)` line above them stands for the earlier calls.
	 */
	function assignTools(tools: ToolExecutionComponent[], run: object, label?: ThinkingLabel): void {
		const visible = tools.filter((tool) => !asTool(tool).hideComponent);
		const hiddenCount = runsShowingAllTools.has(run) ? 0 : Math.max(0, visible.length - MAX_TOOL_LINES);
		visible.forEach((tool, index) => {
			// The first hidden tool draws the `(+ N more)` line in its place.
			const role: Role = index >= hiddenCount
				? { kind: "tool", run }
				: index === 0
					? { kind: "more", hiddenCount, run }
					: { kind: "hidden", run };
			if (index === 0 && label) role.label = label;
			roles.set(tool, role);
		});
	}

	function assignRun(members: (AssistantMessageComponent | ToolExecutionComponent)[]): void {
		const run = members[0]!;
		const thinkers = members.filter(
			(member): member is AssistantMessageComponent =>
				member instanceof AssistantMessageComponent && thinkingRunCount(member) > 0,
		);
		const grouped = thinkers.every((member) => allThinkingHidden(member, thinkingRunCount(member)));

		if (grouped) {
			const label = thinkers.length > 0
				? labelFor(thinkers[0]!, () => thinkers.forEach(revealThinking))
				: undefined;
			const tools = members.filter((member): member is ToolExecutionComponent => member instanceof ToolExecutionComponent);
			for (const member of members) {
				if (member instanceof AssistantMessageComponent) roles.set(member, { kind: "hidden", run });
			}
			// Draw the label at the start of the run. A run that starts with a tool call carries it there.
			if (label && run instanceof AssistantMessageComponent) {
				roles.set(run, { kind: "hidden", label, run });
				assignTools(tools, run);
			} else {
				assignTools(tools, run, label);
			}
			return;
		}

		// Some thinking is visible: keep the original order and compact each part.
		let segment: ToolExecutionComponent[] = [];
		for (const member of members) {
			if (member instanceof ToolExecutionComponent) {
				segment.push(member);
				continue;
			}
			const runs = thinkingRunCount(member);
			if (runs === 0) continue;
			assignTools(segment, run);
			segment = [];
			if (allThinkingHidden(member, runs)) {
				const label = labelFor(member, () => revealThinking(member));
				roles.set(member, { kind: "hidden", label, run });
			}
		}
		assignTools(segment, run);
	}

	function layout(children: readonly unknown[]): void {
		for (const child of children) if (typeof child === "object" && child) roles.delete(child);
		if (toolsExpanded() || !theme) return;
		themeStamp = theme.fg("toolTitle", "x") + theme.fg("thinkingText", "x");

		let members: (AssistantMessageComponent | ToolExecutionComponent)[] = [];
		const flush = () => {
			if (members.length > 0) assignRun(members);
			members = [];
		};
		for (const child of children) {
			if (child instanceof ToolExecutionComponent) {
				members.push(child);
			} else if (child instanceof AssistantMessageComponent && isActivityTurn(child)) {
				members.push(child);
			} else {
				flush();
			}
		}
		flush();
	}

	/** Lines for a component that has a role. Expanded tool calls draw their normal output. */
	function renderRole(child: AssistantMessageComponent | ToolExecutionComponent, role: Role, width: number): string[] {
		const outputPad = child instanceof AssistantMessageComponent ? asAssistant(child).outputPad : 1;
		const label = role.label ? labelLine(role.label.text, width, outputPad) : undefined;
		if (child instanceof ToolExecutionComponent && role.kind === "tool" && asTool(child).expanded) {
			const lines = child.render(width) as string[];
			return label === undefined ? lines : [label, ...lines];
		}

		let key = `${width}|${themeStamp}|${role.kind}|${role.label?.text ?? ""}`;
		let body: () => string[] = () => [];
		if (child instanceof ToolExecutionComponent && role.kind === "tool") {
			const status = toolStatus(asTool(child));
			const text = heading(child);
			key += `|${status}|${text}`;
			body = () => renderRows([{ prefix: branch(theme!, "• ", status), content: text, truncate: true }], width);
		} else if (role.kind === "more") {
			key += `|${role.hiddenCount}`;
			body = () => renderRows(
				[{ prefix: "  ", content: theme!.fg("muted", `(+ ${role.hiddenCount} more)`), truncate: true }],
				width,
			);
		}
		return cachedLines(child, key, () => (label === undefined ? body() : [label, ...body()]));
	}

	function handleRoleMouse(child: object, role: Role, event: MouseEvent): MouseResult {
		const top = spaced.has(child) ? 1 : 0;
		if (event.y < top) return undefined;
		const offset = top + (role.label ? 1 : 0);
		if (role.label && event.y === top) {
			if (!isLeftClick(event)) return undefined;
			role.label.reveal();
			return { handled: true };
		}
		if (child instanceof ToolExecutionComponent && role.kind === "tool" && asTool(child).expanded) {
			return child.handleMouse({ ...event, y: event.y - offset, height: event.height - offset } as never);
		}
		if (!isLeftClick(event)) return undefined;
		if (child instanceof ToolExecutionComponent && role.kind === "tool") {
			fullOutput.add(child);
			setExpanded.call(child, true);
			return { handled: true };
		}
		if (role.kind === "more") {
			runsShowingAllTools.add(role.run);
			return { handled: true };
		}
		return undefined;
	}

	function isTranscript(container: any): boolean {
		if (container instanceof AssistantMessageComponent || container instanceof ToolExecutionComponent) return false;
		const children: unknown[] = container.children ?? [];
		return children.some((child) => child instanceof AssistantMessageComponent || child instanceof ToolExecutionComponent);
	}

	/** The lines with a blank line above. Cached per component so unchanged frames reuse the array. */
	function spacedLines(child: object, lines: readonly string[]): string[] {
		const cached = spacedCache.get(child);
		if (cached?.source === lines) return cached.lines;
		const result = ["", ...lines];
		spacedCache.set(child, { source: lines, lines: result });
		return result;
	}

	function sameLines(a: readonly string[], b: readonly string[]): boolean {
		return a === b || (a.length === b.length && a.every((line, index) => line === b[index]));
	}

	function install(): void {
		// Patch only the transcript container and tool expansion. assistant-background wraps the message
		// renderers, and separate wrappers on the same methods would break its restore on shutdown.
		const containerPrototype = Object.getPrototypeOf(AssistantMessageComponent.prototype);
		const toolPrototype = ToolExecutionComponent.prototype as any;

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
			const parts: (readonly string[])[] = [];
			let lastLine = "";
			let previousRun: object | undefined;
			for (const child of children) {
				const role = roles.get(child);
				let part: readonly string[] = role ? renderRole(child, role, width) : child.render(width);
				// Separate a run from text right above it. Pi's own blocks bring their own blank lines.
				spaced.delete(child);
				if (role && part.length > 0 && role.run !== previousRun && hasText(lastLine)) {
					part = spacedLines(child, part);
					spaced.add(child);
				}
				parts.push(part);
				if (part.length > 0) {
					lastLine = part[part.length - 1]!;
					previousRun = role?.run;
				}
			}
			const previous = this.childLines;
			if (
				previous?.width === width && previous.children.length === children.length &&
				children.every((child, index) => child === previous.children[index] && sameLines(parts[index], previous.parts[index]))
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

		// Ctrl+O calls setExpanded on every tool. Keep each tool's own expansion, which only a click changes.
		patch(toolPrototype, "setExpanded", (original) => {
			setExpanded = original;
			return function (this: ToolExecutionComponent) {
				return original.call(this, fullOutput.has(this));
			};
		});

		patch(toolPrototype, "createResultRegion", (original) => function (this: ToolExecutionComponent, component: unknown) {
			const region = original.call(this, component);
			region.onMouse = (event: MouseEvent): MouseResult => {
				if (!isLeftClick(event)) return undefined;
				if (fullOutput.has(this)) fullOutput.delete(this);
				else fullOutput.add(this);
				setExpanded.call(this, fullOutput.has(this));
				return { handled: true };
			};
			return region;
		});
	}

	function uninstall(): void {
		for (const entry of patches.reverse()) {
			// Leave a renderer that another extension installed later in place.
			if (entry.target[entry.key] !== entry.replacement) continue;
			if (entry.hadOwn) entry.target[entry.key] = entry.original;
			else delete entry.target[entry.key];
		}
		patches = [];
	}

	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		theme = ctx.ui.theme;
		toolsExpanded = () => ctx.ui.getToolsExpanded();
		if (patches.length === 0) install();
	});

	pi.on("session_shutdown", () => {
		if (patches.length === 0) return;
		uninstall();
		theme = undefined;
		toolsExpanded = () => false;
	});
}
