import assert from "node:assert/strict";
import { test } from "node:test";
import { contextLeft } from "../roam/look-and-feel/context-left.ts";

test("the context left is of the window less the compaction reserve", () => {
	assert.deepEqual(contextLeft(undefined, 400_000), { text: "? left", level: "high" });
	assert.deepEqual(contextLeft(0, 400_000), { text: "100% left", level: "high" });
	assert.deepEqual(contextLeft(383_616 * 0.8, 400_000), { text: "20% left", level: "low" });
	assert.deepEqual(contextLeft(399_000, 400_000), { text: "0% left", level: "out" });
});
