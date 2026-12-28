import assert from "node:assert/strict";
import { test } from "node:test";
import { guidance, MAIN, SUBAGENT, timeoutOf } from "../roam/bash-timeout/limits.ts";

test("a call without a timeout gets the default, longer for a subagent", () => {
	assert.equal(timeoutOf(undefined, MAIN), 120);
	assert.equal(timeoutOf(undefined, SUBAGENT), 600);
});

test("a timeout over the longest is lowered; one up to it stays", () => {
	assert.equal(timeoutOf(601, MAIN), 600);
	assert.equal(timeoutOf(600, MAIN), 600);
	assert.equal(timeoutOf(5, MAIN), 5);
	assert.equal(timeoutOf(1_200, SUBAGENT), 1_200);
	assert.equal(timeoutOf(7_200, SUBAGENT), 1_800);
});

test("a timeout bash refuses reaches it unchanged", () => {
	assert.equal(timeoutOf(0, MAIN), 0);
	assert.equal(timeoutOf(-1, MAIN), -1);
});

test("only the main agent is told to spawn a subagent for longer work", () => {
	assert.match(guidance(MAIN, false), /120 seconds when you set none, 600 at most.*spawn a subagent/s);
	assert.match(guidance(SUBAGENT, true), /600 seconds when you set none, 1800 at most/);
	assert.doesNotMatch(guidance(SUBAGENT, true), /spawn a subagent/);
});
