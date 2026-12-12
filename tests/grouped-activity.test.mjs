import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { AssistantMessageComponent, CustomMessageComponent, ToolExecutionComponent } from "@earendil-works/pi-coding-agent";
import { Spacer, Text, visibleWidth } from "@earendil-works/pi-tui";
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

import { renderBackgroundMessage } from "../background/render.ts";

const { CustomEntryComponent } = await import(new URL(
	"./modes/interactive/components/custom-entry.js", import.meta.resolve("@earendil-works/pi-coding-agent"),
));
const { runTimerState } = await import("../transcript/run-timer.ts");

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
	runTimerState().startedAt = undefined;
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

/** The entry worked-for.ts appends when a run settles, with its own standalone rendering. */
function workedFor(seconds) {
	return new CustomEntryComponent(
		{ type: "custom", customType: "worked-for", data: { elapsedSeconds: seconds } },
		() => new Text(`Worked for ${seconds}s`, 1, 0),
	);
}

/** Pi puts a blank line before each user message after the first. */
function nextPrompt(text) {
	return [new Spacer(1), user(text)];
}

/** The live footer: Pi's spinner, then the time. */
function live(seconds) {
	return new RegExp(`^ [⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] Working for ${seconds}s$`);
}

function startRun(secondsAgo) {
	runTimerState().startedAt = performance.now() - secondsAgo * 1000;
}

function notice(kind = "shell", state = "completed", output = "test output") {
	const id = kind + "-1";
	const running = state === "running";
	const exitCode = kind === "agent" || running ? undefined : state === "completed" ? 0 : 1;
	const prefix = running ? "shell check-in:" : kind;
	const outcome = running ? "is still running" : state + (exitCode == null ? "" : " with exit code " + exitCode);
	return new CustomMessageComponent({
		role: "custom", customType: "background", display: true,
		content: `Background ${prefix} ${id} (Build (CI)) ${outcome} after 57s.\n${output}`,
		details: { kind, id, state, exitCode, event: running ? "checkin" : "completion" },
	}, renderBackgroundMessage);
}

test("one block spans settlements, with separate timers and notices in order when expanded", () => {
	start();
	const children = [user("go"), thinkingTurn("begin"), bash("ls"), bash("wait"), workedFor(12),
		notice(), notice("agent"), bash("pwd"), reply("Done."), workedFor(8)];
	const container = transcript(children);
	const lines = render(container);
	const row = headerRow(lines);
	assert.deepEqual(lines.slice(row, row + 6), [
		header("2 earlier tool calls · 1 thinking block"),
		"  ↳ Shell(Build (CI)) · 57s",
		"  ↳ Agent(Build (CI)) · 57s",
		"  • Bash(pwd)",
		" Worked for 20s",
		"",
	]);
	assert.equal(lines.filter(line => line.includes("Worked for")).length, 1);
	assert.ok(click(container, row));
	const expanded = render(container, 100);
	assert.ok(expanded.includes(header("3 tool calls · 2 background returns · 1 thinking block", 100, "▾")));
	assert.deepEqual(expanded.filter(line => /Worked for|↳|test output/.test(line)), [
		" Worked for 12s",
		"  ↳ Shell(Build (CI)) · 57s · exit 0 · shell-1", "    test output",
		"  ↳ Agent(Build (CI)) · 57s · agent-1", "    test output",
		" Worked for 8s",
	]);
	assert.equal(click(container, expanded.indexOf(" Worked for 12s"), 100), undefined);
	assert.ok(click(container, row));
	assert.deepEqual(render(container), lines);
});

test("an idle timer stays still, then adds only the new active time on wake-up", () => {
	start();
	const children = [thinkingTurn("begin"), bash("wait"), workedFor(12)];
	const container = transcript(children);
	assert.equal(render(container).at(-2), " Worked for 12s");
	container.addChild(notice("shell", "running"));
	startRun(8);
	const lines = render(container);
	assert.match(lines.at(-2), live(20));
	assert.match(lines.at(-3), /still running/);
	assert.ok(!lines.some(line => line.includes("Worked for")));
	toggleThinking(children, false);
	const expanded = render(container);
	assert.ok(expanded.includes(" Worked for 12s"));
	assert.match(expanded.at(-2), live(8));
});

test("hidden failures and check-ins are counted; hidden output stays hidden even with Ctrl+O", () => {
	start();
	const failed = notice("agent", "failed", "details");
	failed.setExpanded(true);
	const container = transcript([failed, notice("shell", "running"), bash("a"), bash("b"), bash("c")]);
	assert.equal(render(container, 100)[1], header("1 failed · 1 earlier background return · 1 earlier check-in", 100));
	assert.ok(!render(container).some(line => line.includes("details")));
	assert.ok(render(container, 22).every(line => visibleWidth(line) <= 22));
	assert.ok(click(container, 1));
	assert.ok(render(container).includes("    details"));
});

test("timeouts keep their outcome and do not inherit a successful exit status", () => {
	start();
	const timeout = new CustomMessageComponent({
		role: "custom", customType: "background", display: true,
		content: "Background shell shell-2 (Build) timed out after 1m12s and was killed.\n(no output)",
		details: { kind: "shell", id: "shell-2", state: "timed_out", event: "completion", exitCode: null },
	}, renderBackgroundMessage);
	const container = transcript([timeout]);
	assert.deepEqual(render(container), ["", "  ↳ Shell(Build) · timed out · 1m12s", ""]);
	container.addChild(bash("a"));
	container.addChild(bash("b"));
	container.addChild(bash("c"));
	assert.ok(render(container)[1].includes("1 failed · 1 earlier background return"));
});

test("return expansion supports clicks, short previews, and full output", () => {
	start();
	const shell = notice("shell", "failed", "a\nb\nc\nd\ne\nf");
	const children = [thinkingTurn("waiting"), shell, workedFor(3)];
	const container = transcript(children);
	const lines = render(container);
	const row = lines.findIndex(line => line.includes("↳"));
	assert.match(lines[row], /failed · 57s · exit 1/);
	assert.ok(click(container, row));
	assert.ok(render(container).includes("    f"));
	assert.ok(click(container, row + 1));
	assert.deepEqual(render(container), lines);
	toggleThinking(children, false);
	assert.ok(render(container).includes("    (+ 1 line)"));
	shell.setExpanded(true);
	assert.ok(render(container).includes("    f"));
});

test("replies, prompts and unrelated messages split blocks even around background notices", () => {
	start();
	const other = new CustomMessageComponent({ customType: "other", content: "unrelated" }, () => new Text("other", 0, 0));
	const lines = render(transcript([bash("one"), reply("Update"), workedFor(2), notice(), workedFor(3),
		...nextPrompt("again"), notice("agent"), workedFor(4), other, bash("two"), workedFor(5)]));
	assert.deepEqual(lines.filter(line => /Worked for|Update|again|other/.test(line)), [
		" Worked for 2s", " Update", " Worked for 3s", " again", " Worked for 4s", "other", " Worked for 5s",
	]);
});

test("a finished run shows its time at the bottom of its last work block", () => {
	start();
	const lines = render(transcript([...sampleChildren(), workedFor(55), ...nextPrompt("thanks")]));
	const row = headerRow(lines);
	assert.deepEqual(lines.slice(row, row + 6), [
		header("2 earlier tool calls · 3 thinking blocks"),
		"  • Bash(npm test)",
		"  • Bash(cat a)",
		"  • Bash(cat b)",
		" Worked for 55s",
		"",
	]);
	assert.equal(lines.filter((line) => line.includes("Worked for")).length, 1, "the entry draws nothing itself");
	// One blank line between the reply and the next prompt.
	assert.deepEqual(lines.slice(lines.indexOf(" Fixed."), lines.indexOf(" thanks")), [" Fixed.", "", ""]);
});

test("an expanded block shows the time below its last tool call", () => {
	start();
	const children = [...sampleChildren(), workedFor(55)];
	toggleThinking(children, false);
	const lines = render(transcript(children));
	const footer = lines.indexOf(" Worked for 55s");
	assert.ok(footer > lines.findIndex((line) => line.includes("Bash(cat b)")));
	assert.equal(lines[footer + 1], "");
	assert.ok(footer < lines.indexOf(" Fixed."));
});

test("a run with several work blocks shows its time on the last one only", () => {
	start();
	const lines = render(transcript([...twoBlocks(), workedFor(70)]));
	assert.deepEqual(lines.filter((line) => line.includes("Worked for")), [" Worked for 1m 10s"]);
	const footer = lines.indexOf(" Worked for 1m 10s");
	assert.equal(lines[footer - 1], "  • Bash(pwd)");
	assert.ok(footer > lines.indexOf(" Halfway."));
});

test("a run without a work block gets a block with only its time, above the reply", () => {
	start();
	const lines = render(transcript([
		...sampleChildren(), workedFor(55), ...nextPrompt("thanks"), reply("You're welcome."), workedFor(3),
	]));
	const footer = lines.indexOf(" Worked for 3s");
	assert.deepEqual(lines.slice(footer - 1, footer + 2), ["", " Worked for 3s", ""]);
	assert.ok(footer > lines.indexOf(" thanks"));
	assert.ok(footer < lines.indexOf(" You're welcome."));
	assert.equal(lines.filter((line) => line.includes("Worked for 55s")).length, 1);
});

test("a running run shows a live time on its work block, then above its reply", () => {
	start();
	startRun(12);
	const children = [...sampleChildren().slice(0, -1)];
	let lines = render(transcript(children));
	assert.match(lines[lines.indexOf("  • Bash(cat b)") + 1], live(12));

	lines = render(transcript([...children, reply("Fixed.")]));
	const footer = lines.findIndex((line) => live(12).test(line));
	assert.ok(footer < lines.indexOf(" Fixed."));
	assert.equal(lines[footer - 1], "  • Bash(cat b)");
});

test("a run that has only a prompt so far shows its time below the prompt", () => {
	start();
	startRun(0);
	const lines = render(transcript([...sampleChildren(), workedFor(55), ...nextPrompt("again")]));
	assert.equal(lines.at(-1), "");
	assert.match(lines.at(-2), live(0));
	assert.equal(lines.at(-3), "");
	assert.equal(lines.filter((line) => line.includes("Worked for 55s")).length, 1, "finished runs keep their time");
});

test("clicks skip the time and still reach the components below it", () => {
	start();
	const container = transcript([...twoBlocks(), workedFor(5), ...nextPrompt("hi"), reply("Hello.", "greet"), workedFor(2)]);
	let lines = render(container);
	assert.equal(click(container, lines.indexOf(" Worked for 5s")), undefined);
	assert.equal(click(container, lines.indexOf(" Worked for 2s")), undefined);
	assert.ok(click(container, lines.indexOf("  • Bash(pwd)")));
	lines = render(container);
	assert.ok(lines.some((line) => line.includes("pwd output")));
	// The reply below a footer-only block still gets clicks on its own rows.
	assert.ok(click(container, lines.lastIndexOf(" Thinking...")));
	assert.ok(render(container).includes(" greet"));
});

test("the spinner moves with the clock", async () => {
	start();
	startRun(5);
	const container = transcript([user("go"), thinkingTurn("hmm"), bash("ls")]);
	const frame = () => render(container).find((line) => live(5).test(line)).slice(1, 2);
	const first = frame();
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.notEqual(frame(), first);
});

test("Pi's working row stays hidden, and the transcript redraws while the agent works", async () => {
	const session = start();
	assert.deepEqual(session.calls.workingVisible, [false]);
	assert.equal(session.calls.widgets.size, 1);
	assert.deepEqual(session.calls.widgetLines(60), []);

	session.emit("agent_start");
	const before = session.calls.renders;
	await new Promise((resolve) => setTimeout(resolve, 200));
	assert.ok(session.calls.renders > before);
	session.emit("agent_settled");
	const after = session.calls.renders;
	await new Promise((resolve) => setTimeout(resolve, 200));
	assert.equal(session.calls.renders, after);

	session.shutdown();
	sessions.splice(sessions.indexOf(session), 1);
	assert.deepEqual(session.calls.workingVisible, [false, true]);
	assert.equal(session.calls.widgets.size, 0);
});
