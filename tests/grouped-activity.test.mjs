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
	containerMouse: containerPrototype.handleMouse,
	assistantRender: AssistantMessageComponent.prototype.render,
	toolRender: ToolExecutionComponent.prototype.render,
	toolMouse: ToolExecutionComponent.prototype.handleMouse,
	setExpanded: ToolExecutionComponent.prototype.setExpanded,
};
const sessions = [];
const background = "\x1b[48;";

function start(options) {
	const session = createSession(options);
	session.start();
	sessions.push(session);
	return session;
}

afterEach(() => {
	for (const session of sessions.splice(0).reverse()) session.shutdown();
});

function reply(text, thought = "done") {
	return assistant([{ type: "thinking", thinking: thought }, { type: "text", text }], true, "stop");
}

/** A prompt, a work block of three turns with five tool calls, then a reply. */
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
		reply("Fixed."),
	];
}

/** Two work blocks separated by a reply. */
function twoBlocks() {
	return [
		user("go"),
		thinkingTurn("first thought"),
		bash("ls"),
		reply("Halfway."),
		thinkingTurn("second thought"),
		bash("pwd"),
		reply("Done."),
	];
}

/** The header line at the given width: `▸ ╌╌ <counts> ╌╌…`, filled with dashes. */
function header(counts, width = 60, arrow = "▸") {
	const lead = ` ${arrow} ╌╌ ${counts} `;
	return lead + "╌".repeat(width - lead.length);
}

function headerRow(lines) {
	return lines.findIndex((line) => /^ [▸▾] ╌╌ /.test(line));
}

function toggleThinking(children, hidden) {
	for (const child of children) child.setHideThinkingBlock?.(hidden);
}

test("a collapsed block is a header and the last three tool calls, padded as one block", () => {
	start();
	const lines = render(transcript(sampleChildren()));
	const start_ = headerRow(lines) - 1;
	assert.deepEqual(lines.slice(start_, start_ + 6), [
		"",
		header("2 earlier tool calls · 3 thinking blocks"),
		"  • Bash(npm test)",
		"  • Bash(cat a)",
		"  • Bash(cat b)",
		"",
	]);
	// The reply ends the block and keeps its normal rendering, with its own hidden thinking.
	assert.ok(lines.includes(" Fixed."));
	assert.equal(lines.filter((line) => line === " Thinking...").length, 1);
});

test("the header counts only what is hidden, and an expanded block shows the totals", () => {
	start();
	const children = sampleChildren();
	const container = transcript(children);
	toggleThinking(children, false);
	const lines = render(container);
	assert.equal(lines[headerRow(lines)], header("5 tool calls · 3 thinking blocks", 60, "▾"));

	const few = [user("go"), thinkingTurn("one"), bash("ls")];
	assert.equal(render(transcript(few))[headerRow(render(transcript(few)))], header("1 thinking block"));
});

test("a narrow terminal cuts the header text and keeps the dashes", () => {
	start();
	const lines = render(transcript(sampleChildren()), 30);
	const line = lines[headerRow(lines)];
	assert.equal(line.length, 30);
	assert.match(line, /…/);
	assert.match(line, / ╌╌$/);
});

test("work blocks use the default background and replies keep the message background", () => {
	start({ background: true });
	const raw = transcript(sampleChildren()).render(60);
	const blockHeader = raw.findIndex((line) => line.includes("earlier tool calls"));
	assert.ok(!raw[blockHeader].includes(background));
	const replyLabel = raw.findLastIndex((line) => line.includes("Thinking..."));
	assert.ok(raw[replyLabel].includes(background));
	assert.ok(raw.find((line) => line.includes("Fixed.")).includes(background));
});

test("Ctrl+T expands every block into thinking and short tool results, in order", () => {
	start();
	const children = sampleChildren();
	const container = transcript(children);
	toggleThinking(children, false);
	const lines = render(container);
	const order = ["look around", "Bash(ls)", "run the tests", "Bash(npm test)", "read files", "Bash(cat a)"]
		.map((text) => lines.findIndex((line) => line.includes(text)));
	assert.ok(order.every((index) => index >= 0), lines.join("\n"));
	assert.deepEqual([...order].sort((a, b) => a - b), order);
	assert.ok(lines.includes("  └─ ls output"));
	assert.ok(lines.includes("     (+ 1 line)"));
	// Thinking has a blank line above and below.
	const thought = lines.indexOf(" run the tests");
	assert.equal(lines[thought - 1], "");
	assert.equal(lines[thought + 1], "");
	assert.ok(lines.includes(" done"), "the reply shows its thinking too");
});

test("Ctrl+O shows full output for the shown calls of a collapsed block only", () => {
	start();
	const children = sampleChildren();
	const container = transcript(children);
	for (const child of children) child.setExpanded?.(true);
	const lines = render(container);
	assert.ok(lines.includes(header("2 earlier tool calls · 3 thinking blocks")));
	assert.ok(lines.some((line) => line.includes("cat a output")));
	assert.ok(lines.some((line) => line.includes("1 passed")));
	assert.ok(!lines.some((line) => line.includes("Bash(ls)")));

	toggleThinking(children, false);
	const expanded = render(container);
	assert.ok(expanded.some((line) => line.includes("ls output")));
	assert.ok(expanded.filter((line) => line.includes("second line")).length >= 3);
});

test("clicking a one-line tool call shows its full output and clicking again hides it", () => {
	start();
	const container = transcript(sampleChildren());
	assert.ok(click(container, render(container).indexOf("  • Bash(cat a)")));
	const expanded = render(container);
	assert.ok(expanded.some((line) => line.includes("second line")));

	assert.ok(click(container, expanded.findIndex((line) => line.includes("Bash(cat a)"))));
	assert.ok(render(container).includes("  • Bash(cat a)"));
	assert.ok(!render(container).some((line) => line.includes("second line")));
});

test("clicking a three-line tool call shows its full output", () => {
	start({ background: true });
	const children = sampleChildren();
	const container = transcript(children);
	toggleThinking(children, false);
	const heading = render(container).findIndex((line) => line.includes("Bash(ls)"));
	assert.ok(click(container, heading));
	assert.ok(render(container).some((line) => line.includes("second line")));
});

for (const [name, offset] of [["header", 0], ["blank line above the header", -1]]) {
	test(`clicking the ${name} expands only that block`, () => {
		start();
		const container = transcript(twoBlocks());
		assert.ok(click(container, headerRow(render(container)) + offset));
		const after = render(container);
		assert.ok(after.includes(" first thought"));
		assert.ok(!after.includes(" second thought"));
		assert.ok(after.includes("  • Bash(pwd)"));
	});
}

test("clicking the header of an expanded block collapses it", () => {
	start();
	const children = sampleChildren();
	const container = transcript(children);
	toggleThinking(children, false);
	assert.ok(click(container, headerRow(render(container))));
	const lines = render(container);
	assert.ok(lines.includes(header("2 earlier tool calls · 3 thinking blocks")));
	assert.ok(!lines.includes(" look around"));
});

test("clicking expanded thinking collapses only that block, and Ctrl+T resets clicks", () => {
	start();
	const children = twoBlocks();
	const container = transcript(children);
	toggleThinking(children, false);
	assert.ok(click(container, render(container).indexOf(" second thought")));
	const lines = render(container);
	assert.ok(lines.includes(" first thought"));
	assert.ok(!lines.includes(" second thought"));
	assert.ok(lines.includes("  • Bash(pwd)"));

	toggleThinking(children, true);
	render(container);
	toggleThinking(children, false);
	assert.ok(render(container).includes(" second thought"));
});

test("clicking a reply's thinking shows it for that reply only", () => {
	start({ background: true });
	const container = transcript(twoBlocks());
	const lines = render(container);
	const replyLabel = lines.indexOf(" Thinking...", lines.indexOf(" Halfway.") - 3);
	assert.ok(click(container, replyLabel));
	const after = render(container);
	assert.ok(after.includes(" done"));
	assert.equal(after.filter((line) => line === " done").length, 1);
	assert.ok(!after.includes(" first thought"));
});

test("clicks line up with the block padding", () => {
	start();
	const container = transcript([new Text("notice", 1, 0), thinkingTurn("hmm"), bash("ls")]);
	assert.deepEqual(render(container), [" notice", "", header("1 thinking block"), "  • Bash(ls)", ""]);
	assert.equal(click(container, 4), undefined, "the blank line below the block does nothing");
	assert.ok(click(container, 3));
	assert.ok(render(container).some((line) => line.includes("second line")));
});

test("an expanded block ending in a tool call gets a blank line below", () => {
	start();
	const children = [new Text("notice", 1, 0), thinkingTurn("hmm"), bash("ls"), new Text("after", 1, 0)];
	toggleThinking(children, false);
	const lines = render(transcript(children));
	assert.equal(lines[lines.indexOf(" after") - 1], "");
	assert.equal(lines[lines.indexOf(" hmm") + 1], "");
});

test("a block with a single tool call has a blank line above and below", () => {
	start();
	const container = transcript([
		new Text("notice", 1, 0),
		assistant([{ type: "toolCall", id: "a", name: "bash", arguments: {} }]),
		bash("ls"),
	]);
	assert.deepEqual(render(container), [" notice", "", "  • Bash(ls)", ""]);
});

test("a block that starts with a tool call puts the header above it", () => {
	start();
	const lines = render(transcript([
		reply("Checking."),
		bash("ls"),
		thinkingTurn("next"),
		bash("pwd"),
	]));
	const row = headerRow(lines);
	assert.deepEqual(lines.slice(row - 1, row + 4), ["", header("1 thinking block"), "  • Bash(ls)", "  • Bash(pwd)", ""]);
});

test("shutdown restores every patched method", () => {
	const session = createSession({ background: true });
	session.start();
	assert.notEqual(containerPrototype.render, originals.containerRender);
	session.shutdown();
	assert.equal(containerPrototype.render, originals.containerRender);
	assert.equal(containerPrototype.handleMouse, originals.containerMouse);
	assert.equal(AssistantMessageComponent.prototype.render, originals.assistantRender);
	assert.equal(ToolExecutionComponent.prototype.render, originals.toolRender);
	assert.equal(ToolExecutionComponent.prototype.handleMouse, originals.toolMouse);
	assert.equal(ToolExecutionComponent.prototype.setExpanded, originals.setExpanded);
});

for (const reason of ["new", "resume", "reload"]) {
	test(`restarting after ${reason} does not stack wrappers`, () => {
		const first = createSession({ background: true });
		first.start();
		const expected = transcript(sampleChildren()).render(40);
		first.shutdown(reason);

		start({ background: true });
		assert.deepEqual(transcript(sampleChildren()).render(40), expected);
	});
}
