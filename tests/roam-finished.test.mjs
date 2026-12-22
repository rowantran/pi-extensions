import assert from "node:assert/strict";
import { test } from "node:test";
import { finished } from "../roam/personal/finished.ts";

test("only a session seen working that stopped counts as finished", () => {
	const before = new Map([["a", "working"], ["b", "working"], ["c", "idle"]]);
	const now = new Map([["a", "unread"], ["b", "working"], ["c", "unread"], ["new", "unread"]]);
	assert.deepEqual(finished(before, now), ["a"]);
	assert.deepEqual(finished(new Map(), now), []);
});
