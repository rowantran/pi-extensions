// The worktree skill every project sandbox gets: copied from the plugin's own `skills/` folder to a host folder
// outside Pi's data and state folders (Gondolin refuses to link those in), then linked read-only into the guest's
// user skills folder by `wantedVmSettings`' caller.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** Where the skill is copied on This device: this plugin's own data folder beside Pi's. */
export function worktreeSkillHost(): string {
	const data = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
	return join(data, "rowan.worker-sandbox", "skills", "worktrees");
}

/** Copies the bundled skill to the host folder the sandbox links in, when missing or changed; answers that folder. */
export async function prepareWorktreeSkill(): Promise<string> {
	const folder = worktreeSkillHost();
	const text = await readFile(new URL("./skills/worktrees/SKILL.md", import.meta.url), "utf8");
	const target = join(folder, "SKILL.md");
	const current = await readFile(target, "utf8").catch(() => undefined);
	if (current !== text) {
		await mkdir(folder, { recursive: true });
		await writeFile(target, text, "utf8");
	}
	return folder;
}
