/** The Git branch of a folder, read from its files as a shell prompt does: no `git` process per look. */
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";

const read = (path: string) => readFile(path, "utf8").catch(() => undefined);

/** `folder`'s branch, a short commit when detached, or "" outside a repository. */
export async function branchOf(folder: string): Promise<string> {
	if (!isAbsolute(folder)) return "";
	for (let at = folder; ; at = dirname(at)) {
		const git = join(at, ".git");
		// A worktree's .git is a file naming its real folder.
		const linked = (await read(git))?.match(/^gitdir: (.+)$/m)?.[1];
		const head = (await read(join(linked === undefined ? git : resolve(at, linked), "HEAD")))?.trim();
		if (head !== undefined) return head.startsWith("ref: refs/heads/") ? head.slice(16) : head.slice(0, 7);
		if (at === dirname(at)) return "";
	}
}
