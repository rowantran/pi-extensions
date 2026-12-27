import assert from "node:assert/strict";
import { test } from "node:test";
import { neighbour } from "../roam/session-switch-hotkeys/session-order.ts";

test("goes to the session beside the shown one, round the ends", () => {
	const sessions = ["a", "b", "c"];
	assert.equal(neighbour(sessions, "a", 1), "b");
	assert.equal(neighbour(sessions, "c", 1), "a");
	assert.equal(neighbour(sessions, "a", -1), "c");
});

test("starts at an end when no listed session is shown, and stays when there is no other", () => {
	assert.equal(neighbour(["a", "b"], undefined, 1), "a");
	assert.equal(neighbour(["a", "b"], "a project", -1), "b");
	assert.equal(neighbour(["a"], "a", 1), undefined);
	assert.equal(neighbour([], undefined, -1), undefined);
});
