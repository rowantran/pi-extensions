import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { branchOf } from "../roam/look-and-feel/branch.ts";

test("a branch is found from a subfolder, a worktree and a detached head", async () => {
	const root = await mkdtemp(join(tmpdir(), "roam-branch-"));
	try {
		await mkdir(join(root, "repo/.git/worktrees/w"), { recursive: true });
		await mkdir(join(root, "repo/src"));
		await mkdir(join(root, "tree"));
		await writeFile(join(root, "repo/.git/HEAD"), "ref: refs/heads/rowan/main\n");
		await writeFile(join(root, "repo/.git/worktrees/w/HEAD"), "0123456789abcdef\n");
		await writeFile(join(root, "tree/.git"), `gitdir: ${join(root, "repo/.git/worktrees/w")}\n`);
		assert.equal(await branchOf(join(root, "repo/src")), "rowan/main");
		assert.equal(await branchOf(join(root, "tree")), "0123456");
		assert.equal(await branchOf(root), "");
	} finally {
		await rm(root, { recursive: true });
	}
});
