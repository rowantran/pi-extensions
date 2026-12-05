import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { AssistantMessageComponent, ToolExecutionComponent } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import {
	assistant,
	bash,
	click,
	createSession,
	render,
	thinkingTurn,
	transcript,
	user,
} from "./grouped-activity-harness.mjs";

const containerPrototype = Object.getPrototypeOf(AssistantMessageComponent.prototype);
const originals = {
	containerRender: containerPrototype.render,
	assistantRender: AssistantMessageComponent.prototype.render,
	toolRender: ToolExecutionComponent.prototype.render,
	toolMouse: ToolExecutionComponent.prototype.handleMouse,
	setExpanded: ToolExecutionComponent.prototype.setExpanded,
};
const sessions = [];

function start(options) {
	const session = createSession(options);
	session.start();
	sessions.push(session);
	return session;
}

afterEach(() => {
	for (const session of sessions.splice(0).reverse()) session.shutdown();
});

/** A user prompt, then three thinking turns with five tool calls in total, then a reply. */
function sampleChildren() {
	return [
		user("fix it"),
		thinkingTurn("look around", 2),
		bash("ls"),
		bash("git status"),
		thinkingTurn("run the tests"),
		bash("npm test", "1 passed"),
		thinkingTurn("read files", 2),
		bash("cat a"),
		bash("cat b", "boom", true),
		assistant([{ type: "thinking", thinking: "done" }, { type: "text", text: "Fixed." }], true, "stop"),
	];
}

test("a run of thinking and tool calls renders as one label and its last three tool calls", () => {
	start();
	const lines = render(transcript(sampleChildren()));
	const runStart = lines.indexOf(" Thinking...");
	assert.deepEqual(lines.slice(runStart, runStart + 5), [
		" Thinking...",
		"    (+ 2 more)",
		"  • Bash(npm test)",
		"  • Bash(cat a)",
		"  • Bash(cat b)",
	]);
	// The reply ends the run and keeps its normal rendering.
	assert.ok(lines.includes(" Fixed."));
	assert.equal(lines.filter((line) => line === " Thinking...").length, 2);
});

test("Ctrl+O restores the normal transcript without expanding tool output", () => {
	const children = sampleChildren();
	const container = transcript(children);
	const normal = render(container);

	const session = start();
	session.state.toolsExpanded = true;
	for (const child of children) child.setExpanded?.(true);
	assert.deepEqual(render(container), normal);
	assert.ok(!render(container).some((line) => line.includes("second line")));
});

test("clicking a tool line shows its full output and clicking again hides it", () => {
	start();
	const container = transcript(sampleChildren());
	const row = render(container).indexOf("  • Bash(cat a)");
	assert.ok(click(container, row));
	const expanded = render(container);
	assert.ok(expanded.some((line) => line.includes("second line")));

	const heading = expanded.findIndex((line) => line.includes("Bash(cat a)"));
	assert.ok(click(container, heading));
	assert.ok(render(container).includes("  • Bash(cat a)"));
	assert.ok(!render(container).some((line) => line.includes("second line")));
});

test("clicking the more line shows every tool call in the run", () => {
	start();
	const container = transcript(sampleChildren());
	assert.ok(click(container, render(container).indexOf("    (+ 2 more)")));
	const lines = render(container);
	assert.ok(lines.includes("  • Bash(ls)"));
	assert.ok(lines.includes("  • Bash(git status)"));
	assert.ok(!lines.some((line) => line.includes("more)")));
});

test("clicking the label shows the run's thinking between its tool calls", () => {
	start();
	const container = transcript(sampleChildren());
	assert.ok(click(container, render(container).indexOf(" Thinking...")));
	const lines = render(container);
	const order = ["look around", "Bash(ls)", "run the tests", "Bash(npm test)", "read files", "Bash(cat a)"]
		.map((text) => lines.findIndex((line) => line.includes(text)));
	assert.ok(order.every((index) => index >= 0), lines.join("\n"));
	assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test("Ctrl+T shows thinking in order and compacts the tool calls between thoughts", () => {
	start();
	const children = sampleChildren();
	const container = transcript(children);
	for (const child of children) child.setHideThinkingBlock?.(false);
	const lines = render(container);
	assert.ok(lines.includes(" look around"));
	assert.ok(lines.includes("  • Bash(ls)"));
	assert.ok(!lines.some((line) => line.includes("more)")));
});

test("hidden thinking between visible thoughts renders as a one-line label", () => {
	start();
	const children = sampleChildren();
	children[1].setHideThinkingBlock(false);
	const lines = render(transcript(children));
	const index = lines.indexOf(" run the tests");
	assert.equal(index, -1);
	const label = lines.indexOf(" Thinking...");
	assert.equal(lines[label + 1], "  • Bash(npm test)");
});

test("a run that starts with tool calls puts the label on the first call", () => {
	start();
	const lines = render(transcript([
		assistant([{ type: "text", text: "Checking." }, { type: "toolCall", id: "a", name: "bash", arguments: {} }]),
		bash("ls"),
		thinkingTurn("next"),
		bash("pwd"),
	]));
	const label = lines.indexOf(" Thinking...");
	assert.deepEqual(lines.slice(label, label + 3), [" Thinking...", "  • Bash(ls)", "  • Bash(pwd)"]);
});

test("a run right below text starts with a blank line, and clicks still find the label", () => {
	start();
	const container = transcript([new Text("notice", 1, 0), thinkingTurn("hmm"), bash("ls")]);
	const lines = render(container);
	assert.deepEqual(lines, [" notice", "", " Thinking...", "  • Bash(ls)"]);
	assert.equal(click(container, 1), undefined);
	assert.ok(click(container, 2));
	assert.ok(render(container).includes(" hmm"));
});

test("the label keeps the assistant background when it is installed", () => {
	start({ background: true });
	const container = transcript(sampleChildren());
	const raw = container.render(40);
	const label = raw.find((line) => line.includes("Thinking..."));
	assert.match(label, /\x1b\[48;/);
});

test("with the assistant background, clicking a tool heading reaches the heading row", () => {
	const session = start({ background: true });
	session.state.toolsExpanded = true;
	const children = [user("go"), bash("ls")];
	const container = transcript(children);
	const heading = render(container).findIndex((line) => line.includes("Bash(ls)"));
	assert.ok(click(container, heading));
	assert.ok(render(container).some((line) => line.includes("second line")));
});

test("shutdown restores every patched method", () => {
	const session = createSession({ background: true });
	session.start();
	assert.notEqual(containerPrototype.render, originals.containerRender);
	session.shutdown();
	assert.equal(containerPrototype.render, originals.containerRender);
	assert.equal(AssistantMessageComponent.prototype.render, originals.assistantRender);
	assert.equal(ToolExecutionComponent.prototype.render, originals.toolRender);
	assert.equal(ToolExecutionComponent.prototype.handleMouse, originals.toolMouse);
	assert.equal(ToolExecutionComponent.prototype.setExpanded, originals.setExpanded);
	assert.ok(!Object.hasOwn(AssistantMessageComponent.prototype, "handleMouse"));
});

for (const reason of ["new", "resume", "reload"]) {
	test(`restarting after ${reason} does not stack wrappers`, () => {
		const first = createSession({ background: true });
		first.start();
		const children = sampleChildren();
		const expected = transcript(children).render(40);
		first.shutdown(reason);

		const next = start({ background: true });
		assert.deepEqual(transcript(sampleChildren()).render(40), expected);
		assert.ok(next);
	});
}
