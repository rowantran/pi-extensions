import { CustomMessageComponent, type Theme } from "@earendil-works/pi-coding-agent";
import { NOTICE_RENDER_MAX_OUTPUT_LINES } from "../background/render.ts";
import { branch, type CompactStatus, type DisplayRow, isRecord, renderRows, toolHeading } from "../compact-tools.ts";

// Pi exposes setExpanded but keeps the corresponding state and custom message private.
function internals(component: CustomMessageComponent) {
	return component as unknown as {
		message: { customType: string; content: unknown; details?: unknown };
		_expanded: boolean;
	};
}

export function isBackground(child: unknown): child is CustomMessageComponent {
	if (!(child instanceof CustomMessageComponent)) return false;
	const { customType, content, details } = internals(child).message;
	return customType === "background" && typeof content === "string" && isRecord(details) &&
		(details.kind === "shell" || details.kind === "agent") &&
		(details.event === "checkin" || details.event === "completion");
}

export function backgroundExpanded(component: CustomMessageComponent): boolean {
	return internals(component)._expanded;
}

export function backgroundStatus(component: CustomMessageComponent): CompactStatus {
	const { state, event } = internals(component).message.details as Record<string, unknown>;
	if (event === "checkin") return "running";
	return state === "completed" ? "success" : "error";
}

/** Render the same saved notice at three levels: one line, short output, or full output. */
export function backgroundLines(component: CustomMessageComponent, collapsed: boolean, theme: Theme, width: number) {
	const { content, details } = internals(component).message;
	const { kind, state, exitCode, id } = details as Record<string, unknown>;
	const full = backgroundExpanded(component);
	const brief = collapsed && !full;
	const status = backgroundStatus(component);
	const text = content as string;
	const end = text.indexOf("\n");
	const first = end < 0 ? text : text.slice(0, end);
	// Saved messages only carry the name and elapsed time in the first line. Keep the
	// whole heading if its format is unfamiliar rather than losing the description.
	const match = first.match(/^Background (?:shell|agent)(?: check-in:)? \S+ \((.*)\) .+ after ((?:\d+[hms])+)(?: and was killed)?\.$/);
	const title = toolHeading(theme, kind === "shell" ? "Shell" : "Agent", match?.[1] ?? first);
	const info = [];
	if (status === "running") info.push("still running");
	if (state === "timed_out") info.push("timed out");
	else if (status === "error") info.push("failed");
	if (match) info.push(match[2]);
	if ((!brief || status === "error") && typeof exitCode === "number") info.push(`exit ${exitCode}`);
	const signal = first.match(/exit code signal (\S+) after /)?.[1];
	if (signal) info.push(signal);
	if (!brief && id) info.push(String(id));
	const rows: DisplayRow[] = [{
		prefix: branch(theme, "↳ ", status),
		content: title + theme.fg("dim", info.length ? " · " + info.join(" · ") : ""),
		truncate: brief,
	}];
	if (!brief && end >= 0) {
		const output = text.slice(end + 1).split("\n");
		const shown = full ? output : output.slice(0, NOTICE_RENDER_MAX_OUTPUT_LINES);
		for (const line of shown) rows.push({ prefix: "  ", content: theme.fg("dim", line || " ") });
		const hidden = output.length - shown.length;
		if (hidden) rows.push({ prefix: "  ", content: theme.fg("dim", `(+ ${hidden} ${hidden === 1 ? "line" : "lines"})`) });
	}
	return renderRows(rows, width);
}
