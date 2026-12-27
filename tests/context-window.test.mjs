import assert from "node:assert/strict";
import { test } from "node:test";
import contextWindow from "../context-window.ts";

function setup() {
	const hooks = {};
	contextWindow({ on: (event, fn) => { hooks[event] = fn; } });
	const catalog = [];
	const available = [];
	const ctx = { modelRegistry: { getAll: () => catalog, getAvailable: () => available }, scopedModels: [] };
	return { ctx, catalog, available, emit: (event) => hooks[event]({}, ctx) };
}

test("applies the window to selected, scoped and routed models across providers", () => {
	const { ctx, catalog, emit } = setup();
	ctx.model = { provider: "openai", id: "gpt-7-astra", contextWindow: 272_000 };
	const scoped = { provider: "isara", id: "gemini/gemini-5.1-neon", contextWindow: 1_048_576 };
	ctx.scopedModels.push({ model: scoped });
	catalog.push(
		{ id: "us.anthropic.claude-opus-6", contextWindow: 1_000_000 },
		{ id: "coding", isaraRoute: { model: "openai/gpt-7" }, contextWindow: 272_000 },
		{ id: "google/gemini-4-neon:batch", contextWindow: 1_000_000 },
		{ id: "gpt-6-sol", contextWindow: 500_000 },
	);
	emit("session_start");
	for (const model of [ctx.model, scoped, ...catalog]) assert.equal(model.contextWindow, 400_000, model.id);
});

test("caps every larger window whatever its family and leaves smaller limits alone", () => {
	const { catalog, emit } = setup();
	catalog.push(
		{ id: "gpt-4o", contextWindow: 128_000 },
		{ id: "claude-haiku", contextWindow: 200_000 },
		{ id: "gemini-4-neon", contextWindow: 272_000 },
		{ id: "other", contextWindow: 272_000 },
		{ id: "gemini-4-argon", contextWindow: 1_048_576 },
		{ id: "openai/gpt-oss-120b", contextWindow: 500_000 },
		{ id: "some-other-model", contextWindow: 800_000 },
	);
	emit("session_start");
	assert.equal(catalog[0].contextWindow, 128_000);
	assert.equal(catalog[1].contextWindow, 200_000);
	assert.equal(catalog[2].contextWindow, 272_000);
	assert.equal(catalog[3].contextWindow, 272_000);
	assert.equal(catalog[4].contextWindow, 400_000);
	assert.equal(catalog[5].contextWindow, 400_000);
	assert.equal(catalog[6].contextWindow, 400_000);
});

test("covers a model switch and new objects published by a catalog refresh", () => {
	const { ctx, catalog, available, emit } = setup();
	emit("session_start");
	ctx.model = { id: "claude-fable-5-2", contextWindow: 1_000_000 };
	emit("model_select");
	assert.equal(ctx.model.contextWindow, 400_000);
	catalog.push({ id: "gpt-6.3-astra", contextWindow: 272_000 });
	available.push({ ...catalog[0] });
	emit("input");
	assert.equal(catalog[0].contextWindow, 400_000);
	assert.equal(available[0].contextWindow, 400_000);
});
