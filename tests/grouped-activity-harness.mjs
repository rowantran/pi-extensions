// Shared setup for grouped-activity tests: fake sessions, transcript components, and plain-text rendering.
import {
	AssistantMessageComponent,
	initTheme,
	ToolExecutionComponent,
	UserMessageComponent,
} from "@earendil-works/pi-coding-agent";

// Use the host's Container, just like the extension. npm ci can install a separate
// copy of pi-tui at the top level whose prototype Pi never renders through.
const Container = Object.getPrototypeOf(AssistantMessageComponent.prototype).constructor;

initTheme("dark");
const { theme } = await import(new URL(
	"./modes/interactive/theme/theme.js", import.meta.resolve("@earendil-works/pi-coding-agent"),
));

const { default: compactTools } = await import("../compact-tools.ts");
const { default: groupedActivity } = await import("../grouped-activity.ts");
const { default: assistantBackground } = await import("../assistant-background.ts");

export const tools = new Map();
compactTools({
	registerShortcut() {},
	registerCommand() {},
	registerTool(tool) {
		tools.set(tool.name, tool);
	},
});

export const ui = { requestRender() {} };

export function createSession({ background = false } = {}) {
	const state = { toolsExpanded: false };
	const handlers = [];
	const fakePi = (target) => ({
		on(event, handler) {
			target.push([event, handler]);
		},
	});
	if (background) assistantBackground(fakePi(handlers));
	groupedActivity(fakePi(handlers));
	const calls = {
		workingVisible: [],
		widgets: new Map(),
		renders: 0,
		widgetLines: (width) => [...calls.widgets.values()].flatMap((widget) => widget.render(width)),
	};
	const fakeTui = { requestRender: () => calls.renders++ };
	const ctx = {
		mode: "tui",
		hasUI: true,
		ui: {
			theme,
			getToolsExpanded: () => state.toolsExpanded,
			setWorkingVisible: (visible) => calls.workingVisible.push(visible),
			setWidget: (key, factory) => {
				if (factory) calls.widgets.set(key, factory(fakeTui, theme));
				else calls.widgets.delete(key);
			},
		},
	};
	const emit = (name) => {
		for (const [event, handler] of handlers) if (event === name) handler({ type: name }, ctx);
	};
	return {
		state,
		calls,
		emit,
		start: () => emit("session_start"),
		shutdown: () => emit("session_shutdown"),
	};
}

export function assistant(content, hideThinking = true, stopReason = "toolUse") {
	return new AssistantMessageComponent({ role: "assistant", content, stopReason }, hideThinking);
}

export function thinkingTurn(thought, toolCount = 1, hideThinking = true) {
	const content = [{ type: "thinking", thinking: thought }];
	for (let index = 0; index < toolCount; index++) {
		content.push({ type: "toolCall", id: `call-${index}`, name: "bash", arguments: {} });
	}
	return assistant(content, hideThinking);
}

export function bash(command, output = `${command} output\nsecond line`, isError = false) {
	const component = new ToolExecutionComponent(
		"bash",
		`id-${command}`,
		{ command },
		{},
		tools.get("bash"),
		ui,
		process.cwd(),
	);
	component.updateResult({ content: [{ type: "text", text: output }], isError }, false);
	return component;
}

export function user(text) {
	return new UserMessageComponent(text);
}

export function transcript(children) {
	const container = new Container();
	for (const child of children) container.addChild(child);
	return container;
}

export function plain(lines) {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: strip terminal escapes
	return lines.map((line) => line.replace(/\x1b\[[0-9;]*m|\x1b\]8;;[^\x07]*\x07|\x1b\]133;[A-Z]\x07/g, "").trimEnd());
}

export function render(container, width = 60) {
	return plain(container.render(width));
}

export function click(container, row, width = 60) {
	container.render(width);
	const lines = container.render(width);
	return container.handleMouse({
		type: "click",
		button: "left",
		x: 4,
		y: row,
		screenX: 4,
		screenY: row,
		width,
		height: lines.length,
		shift: false,
		alt: false,
		ctrl: false,
	});
}
