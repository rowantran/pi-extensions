import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnedName } from "../roam/personal/spawned-name.ts";

test("a subagent's name is read from a call's arguments, whole or cut", () => {
	assert.equal(spawnedName({ kind: "object", value: { name: "reviewer", task: "Review." } }), "reviewer");
	assert.equal(spawnedName({ kind: "cut", text: '{"name":"reviewer","task":"Review the' }), "reviewer");
	assert.equal(spawnedName({ kind: "cut", text: '{"task":"Review the' }), undefined);
	assert.equal(spawnedName({ kind: "object", value: { name: 3 } }), undefined);
	assert.equal(spawnedName({ kind: "object", value: {} }), undefined);
});
