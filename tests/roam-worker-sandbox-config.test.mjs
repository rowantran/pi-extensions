// Unit tests for the addon's pure configuration rules (no server or VM needed).

import assert from "node:assert/strict";
import { test } from "node:test";
import {
	applyDefaultsPatch,
	applyProjectPatch,
	mergedMounts,
	plain,
	sameVmSettings,
	wantedVmSettings,
	withEnableInput,
	withWorktreeSkill,
	GUEST_WORKTREE_SKILL,
} from "../roam/worker-sandbox/config.ts";

const defaults = {
	mounts: [{ host: "/global", guest: "/global", writable: false }],
	allowedHosts: ["registry.npmjs.org"],
	memory: 2048,
	cpus: 2,
	disk: 8,
	idleMinutes: 15,
};

const empty = {
	enabled: false,
	hostFolder: "",
	guestFolder: "",
	extraMounts: [],
	allowedHosts: null,
	memory: null,
	cpus: null,
	disk: null,
	idleMinutes: null,
	sandbox: "",
	problem: null,
};

test("global and project patches keep omitted fields and accept explicit null overrides", () => {
	const merged = applyDefaultsPatch(defaults, { memory: 3072, mounts: undefined });
	assert.equal(merged.memory, 3072);
	assert.deepEqual(merged.mounts, defaults.mounts);
	assert.equal(merged.cpus, 2);

	const base = {
		...empty,
		enabled: true,
		hostFolder: "/project",
		guestFolder: "/workspace/app",
		extraMounts: [{ host: "/extra", guest: "/extra", writable: false }],
		allowedHosts: ["example.com"],
		memory: 4096,
		problem: "old",
	};
	const changed = applyProjectPatch(base, {
		guestFolder: "/workspace",
		allowedHosts: null,
		memory: undefined,
		extraMounts: [],
	});
	assert.equal(changed.hostFolder, "/project");
	assert.equal(changed.guestFolder, "/workspace");
	assert.equal(changed.allowedHosts, null);
	assert.equal(changed.memory, 4096);
	assert.deepEqual(changed.extraMounts, []);
	assert.equal(changed.problem, "old");
});

test("enable input fills folders from the stored state or request", () => {
	assert.deepEqual(
		{ hostFolder: withEnableInput(empty, { hostFolder: "/project" }).hostFolder, guestFolder: withEnableInput(empty, { hostFolder: "/project" }).guestFolder },
		{ hostFolder: "/project", guestFolder: "/project" },
	);
	const base = { ...empty, hostFolder: "/project", guestFolder: "/old" };
	assert.equal(withEnableInput(base, {}).guestFolder, "/old");
	assert.equal(withEnableInput(base, { guestFolder: "/new" }).guestFolder, "/new");
	assert.equal(withEnableInput(base, { guestFolder: "/new" }).hostFolder, "/project");
});

test("wanted VM settings merge project folder, global mounts, and project extras", () => {
	const state = {
		...empty,
		hostFolder: "/project",
		guestFolder: "/workspace/app",
		extraMounts: [{ host: "/extra", guest: "/extra", writable: true }],
		memory: 4096,
		allowedHosts: null,
	};
	assert.deepEqual(mergedMounts(state, defaults), [
		{ host: "/project", guest: "/workspace/app", writable: true },
		...defaults.mounts,
		...state.extraMounts,
	]);
	assert.deepEqual(wantedVmSettings(state, defaults), {
		mounts: [
			{ host: "/project", guest: "/workspace/app", writable: true },
			...defaults.mounts,
			...state.extraMounts,
		],
		allowedHosts: defaults.allowedHosts,
		memory: 4096,
		cpus: defaults.cpus,
		disk: defaults.disk,
		idleMinutes: defaults.idleMinutes,
	});
});

test("VM settings comparison checks mounts, hosts, resources, and idle time", () => {
	const wanted = wantedVmSettings({ ...empty, hostFolder: "/project", guestFolder: "/project" }, defaults);
	const current = { ...wanted, secrets: [] };
	assert.equal(sameVmSettings(current, wanted), true);
	assert.equal(sameVmSettings({ ...current, memory: 1024 }, wanted), false);
	assert.equal(sameVmSettings({ ...current, idleMinutes: 30 }, wanted), false);
	assert.equal(sameVmSettings({ ...current, allowedHosts: [...current.allowedHosts, "example.com"] }, wanted), false);
	assert.equal(
		sameVmSettings(
			{ ...current, mounts: current.mounts.map((mount) => ({ ...mount, writable: !mount.writable })) },
			wanted,
		),
		false,
	);
});

test("the worktree skill is a read-only mount in the guest's user skills folder", () => {
	const wanted = wantedVmSettings({ ...empty, hostFolder: "/project", guestFolder: "/project" }, defaults);
	const withSkill = withWorktreeSkill(wanted, "/home/me/.local/share/rowan.worker-sandbox/skills/worktrees");
	assert.equal(withSkill.mounts.length, wanted.mounts.length + 1);
	assert.deepEqual(withSkill.mounts.at(-1), {
		host: "/home/me/.local/share/rowan.worker-sandbox/skills/worktrees",
		guest: GUEST_WORKTREE_SKILL,
		writable: false,
	});
	assert.equal(GUEST_WORKTREE_SKILL, "/root/.config/pi/skills/worktrees");
});

test("plain makes a JSON copy of Chord arguments", () => {
	const value = { nested: { list: [1, 2] } };
	const copy = plain(value);
	assert.deepEqual(copy, value);
	assert.notEqual(copy, value);
	assert.notEqual(copy.nested, value.nested);
});
