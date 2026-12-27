import assert from "node:assert/strict";
import { test } from "node:test";
import { asksHere, BELL, finishedUnseen, tabTitle } from "../roam/browser-tab-bell/bell.ts";

test("the tab's title has the session, and the bell first while it rings", () => {
	assert.equal(tabTitle("Fix the bar", false), "Fix the bar -- Pi Roam");
	assert.equal(tabTitle("Fix the bar", true), `${BELL}Fix the bar -- Pi Roam`);
	assert.equal(tabTitle("", false), "Pi Roam");
	assert.equal(tabTitle("", true), `${BELL}Pi Roam`);
});

test("a run that ends while the window has no focus rings until the window has it", () => {
	let rang = false;
	let before;
	const look = (now, focused) => {
		rang = finishedUnseen(rang, before, now, focused);
		before = now;
		return rang;
	};
	assert.equal(look("working", false), false); // the first look never rings
	assert.equal(look("working", false), false);
	assert.equal(look("idle", false), true); // finished in the background
	assert.equal(look("idle", false), true);
	assert.equal(look("working", false), true); // still unseen while the next run goes on
	assert.equal(look("working", true), false); // the window got the focus
	assert.equal(look("failed", true), false); // ended in front of you
	assert.equal(look("working", false), false);
	assert.equal(look("failed", false), true); // a failure rings too
});

test("the first look at a session never rings", () => {
	assert.equal(finishedUnseen(false, undefined, "idle", false), false);
	assert.equal(finishedUnseen(false, undefined, "failed", false), false);
	assert.equal(finishedUnseen(false, "idle", "unread", false), false);
});

test("a waiting request rings the session it was asked in", () => {
	const requests = [
		{ workspace: "project", conversation: { session: "s1" } },
		{ workspace: "s2" },
	];
	assert.equal(asksHere(requests, "s1"), true);
	assert.equal(asksHere(requests, "s2"), true);
	assert.equal(asksHere(requests, "project-other"), false);
	assert.equal(asksHere([], "s1"), false);
});
