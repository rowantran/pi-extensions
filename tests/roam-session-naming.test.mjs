import assert from "node:assert/strict";
import { test } from "node:test";
import { checked, isAutomatic, isDue, UNNAMED } from "../roam/auto-session-rename/session-naming.ts";
import { titleContext } from "../session-name/title.ts";

test("only Pi Roam's own name from the first message is replaced by a first title", () => {
	const message = "Fix  the login\nredirect";
	assert.equal(isAutomatic("Fix the login redirect", UNNAMED, message), true);
	assert.equal(isAutomatic("Fix", UNNAMED, message), false);
	assert.equal(isAutomatic("Login work", UNNAMED, message), false);
	assert.equal(isAutomatic("", UNNAMED, ""), false);
	const long = "word ".repeat(40);
	assert.equal(isAutomatic(long.slice(0, 100).trimEnd(), UNNAMED, long), true);
	assert.equal(isAutomatic(long.slice(0, 50).trimEnd(), UNNAMED, long), false);
});

test("a renamed session is left alone, also when it is renamed to its first message", () => {
	const named = { ...UNNAMED, title: "Fix login" };
	assert.equal(isAutomatic("Fix login", named, "Fix the login"), true);
	assert.equal(isAutomatic("Mine", named, "Fix the login"), false);
	assert.equal(isAutomatic("Fix the login", named, "Fix the login"), false);
});

test("updates come at user turns 4, 8, 16 and after a compaction, missed ones as one", () => {
	let naming = { ...UNNAMED, title: "A" };
	const due = [];
	for (let turn = 1; turn <= 17; turn++) {
		if (!isDue(naming, turn, 0)) continue;
		due.push(turn);
		naming = checked(naming, turn, 0);
	}
	assert.deepEqual(due, [4, 8, 16]);
	assert.equal(checked(UNNAMED, 9, 0).nextTurn, 16);
	assert.equal(isDue(naming, 17, 50), true);
	assert.equal(isDue(checked(naming, 17, 50), 17, 50), false);
});

test("the title after a compaction is made from its summary and what followed", () => {
	const said = (role, text) => ({ role, text });
	const all = [said("user", "old"), said("assistant", "older"), said("user", "new"), said("assistant", "done")];
	const compaction = { summary: "The summary", kept: all.slice(2) };
	assert.equal(titleContext(all, compaction, false, true), "The summary\n\nRecent conversation:\nUser: new\n\nAssistant: done");
	assert.equal(titleContext(all, compaction, false, false), "User: new\n\nAssistant: done");
});
