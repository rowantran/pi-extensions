import {
	AssistantMessageComponent,
	type ExtensionAPI,
	type Theme,
	ToolExecutionComponent,
} from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";

type BackgroundGlobal = typeof globalThis & { __piExtensionsAssistantBackground?: boolean };

/**
 * True while this extension draws the assistant background. A global, not module state, because Pi
 * can evaluate this file once per extension that imports it.
 */
export function assistantBackgroundActive(): boolean {
	return (globalThis as BackgroundGlobal).__piExtensionsAssistantBackground === true;
}

type MouseEvent = { y: number; height: number };

export default function assistantBackground(pi: ExtensionAPI): void {
	let originalAssistantRender = AssistantMessageComponent.prototype.render;
	let originalToolRender = ToolExecutionComponent.prototype.render;
	let originalToolHandleMouse = ToolExecutionComponent.prototype.handleMouse;
	let activeTheme: Theme | undefined;
	let installed = false;
	// Tools whose last render dropped the leading spacer. Their mouse rows move up by one.
	const withoutSpacer = new WeakSet<ToolExecutionComponent>();

	function renderWithAgentBackground(
		this: AssistantMessageComponent,
		width: number,
	): string[] {
		const lines = originalAssistantRender.call(this, width);
		if (!activeTheme || lines.length === 0) {
			return lines;
		}

		const background = (line: string): string => {
			const padding = " ".repeat(Math.max(0, width - visibleWidth(line)));
			return activeTheme?.bg("customMessageBg", `${line}${padding}`) ?? line;
		};
		return [...lines.map(background), background("")];
	}

	function renderToolWithoutLeadingSpacer(
		this: ToolExecutionComponent,
		width: number,
	): string[] {
		const lines = originalToolRender.call(this, width);
		if (lines[0] !== "") {
			withoutSpacer.delete(this);
			return lines;
		}
		withoutSpacer.add(this);
		return lines.slice(1);
	}

	function handleToolMouseWithoutLeadingSpacer(
		this: ToolExecutionComponent,
		event: MouseEvent,
	) {
		if (!withoutSpacer.has(this)) return originalToolHandleMouse.call(this, event as never);
		return originalToolHandleMouse.call(this, { ...event, y: event.y + 1, height: event.height + 1 } as never);
	}

	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		activeTheme = ctx.ui.theme;
		if (installed) return;

		// Pi caches the factory across session switches, so install per session,
		// not at module load. Capture any renderers installed by other extensions.
		originalAssistantRender = AssistantMessageComponent.prototype.render;
		originalToolRender = ToolExecutionComponent.prototype.render;
		originalToolHandleMouse = ToolExecutionComponent.prototype.handleMouse;
		AssistantMessageComponent.prototype.render = renderWithAgentBackground;
		ToolExecutionComponent.prototype.render = renderToolWithoutLeadingSpacer;
		ToolExecutionComponent.prototype.handleMouse = handleToolMouseWithoutLeadingSpacer as never;
		(globalThis as BackgroundGlobal).__piExtensionsAssistantBackground = true;
		installed = true;
	});

	pi.on("session_shutdown", () => {
		if (!installed) return;
		activeTheme = undefined;
		if (AssistantMessageComponent.prototype.render === renderWithAgentBackground) {
			AssistantMessageComponent.prototype.render = originalAssistantRender;
		}
		if (ToolExecutionComponent.prototype.render === renderToolWithoutLeadingSpacer) {
			ToolExecutionComponent.prototype.render = originalToolRender;
		}
		if (ToolExecutionComponent.prototype.handleMouse === (handleToolMouseWithoutLeadingSpacer as never)) {
			ToolExecutionComponent.prototype.handleMouse = originalToolHandleMouse;
		}
		(globalThis as BackgroundGlobal).__piExtensionsAssistantBackground = false;
		installed = false;
	});
}
