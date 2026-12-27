import assert from "node:assert/strict";
import { test } from "node:test";
import { withWindow } from "../roam/custom-context-window/context-window.ts";

const windowOf = (id, contextWindow, model) =>
	withWindow({ id, contextWindow, ...(model === undefined ? {} : { isaraRoute: { model } }) }).contextWindow;

test("large models get 400k, by id or by the route behind an alias", () => {
	assert.equal(windowOf("gpt-6.3-astra", 272_000), 400_000);
	assert.equal(windowOf("claude-opus-5-6", 1_000_000), 400_000);
	assert.equal(windowOf("gemini/gemini-4-neon", 1_048_576), 400_000);
	assert.equal(windowOf("coding", 272_000, "openai/gpt-7"), 400_000);
});

test("caps larger windows of every family and leaves smaller limits alone", () => {
	assert.equal(windowOf("gpt-4o", 128_000), 128_000);
	assert.equal(windowOf("claude-haiku", 200_000), 200_000);
	assert.equal(windowOf("gemini-4-neon", 272_000), 272_000);
	assert.equal(windowOf("other", 272_000), 272_000);
	assert.equal(windowOf("gemini-4-argon", 1_048_576), 400_000);
	assert.equal(windowOf("openai/gpt-oss-120b", 500_000), 400_000);
	assert.equal(windowOf("grok-5", 1_000_000), 400_000);
});
