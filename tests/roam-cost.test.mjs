import assert from "node:assert/strict";
import { test } from "node:test";
import { costOf, dollars } from "../roam/look-and-feel/cost.ts";

test("a cost is every model's and tool's in the ledger", () => {
	const spent = (total) => ({ cost: { total } });
	assert.equal(costOf(undefined), 0);
	assert.equal(dollars(costOf({ models: { a: spent(1.5), b: spent(0.25) }, tools: { t: spent(0.0301) } })), "$1.780");
});
