---
name: worktrees-in-sandbox
description: Use when creating, working in, or cleaning up a Git worktree inside a project sandbox. Keeps worktrees under the main checkout so both the sandbox and the host can see them.
metadata:
  purpose: Prevent losing work in a worktree path that exists only in the sandbox or is not mounted on the host.
  audience: Coding agents working in a project sandbox machine (a Gondolin micro-VM).
  injection: Installed as a user skill on every project sandbox machine, so it is offered automatically in its sessions.
---
# Worktrees inside a sandbox

A project sandbox mounts the project's main checkout at its host path, plus whatever extra folders the sandbox is configured to link in. Folders outside those mounts, such as `~/worktrees/...`, `~/.config/...` or `/tmp/...`, are either not on the host or not on the sandbox. A worktree created at `~/worktrees/<name>` inside the sandbox is invisible to the host and may be lost.

## Put every worktree under the main checkout

Use `<main-checkout>/.worktrees/<name>`, where `<main-checkout>` is the primary checkout folder (the one containing the `.git` directory, not a linked worktree). That folder is mounted in the sandbox and visible on the host.

```sh
# MAIN is the primary checkout, even when called from a linked worktree.
MAIN=$(git rev-parse --path-format=absolute --git-common-dir | xargs dirname)

# Keep the worktree folder out of status without committing it.
grep -qxF '.worktrees/' "$MAIN/.git/info/exclude" || echo '.worktrees/' >> "$MAIN/.git/info/exclude"

# Start from current origin/main (restack by default).
git -C "$MAIN" fetch origin
git -C "$MAIN" merge --ff-only origin/main   # only if main is clean
git -C "$MAIN" worktree add .worktrees/<name> -b <branch> origin/main
```

- Work in `"$MAIN/.worktrees/<name>"` for all edits, builds, tests and commits.
- Do not modify the primary checkout, except fast-forwarding `main` as above.
- Check `git worktree list` first: if the branch already has a worktree, reuse it instead of creating a second.
- The same path works on the host too, so use it whenever you are unsure whether a task runs in a sandbox.

## Working in the worktree

- A linked worktree does not share the main checkout's `node_modules` or other untracked, ignored files. Run `npm install --ignore-scripts` in the worktree, or symlink `node_modules` from the main checkout if that is safe for the task.
- Base new PR branches on `origin/main`, not stale local `main`; for a stack of PRs, follow the `gh-stack` skill and keep each branch a fast-forward on top of the one below.
- Submit PRs as drafts by default, from the worktree's branch.

## Cleaning up

```sh
git -C "$MAIN" worktree remove .worktrees/<name>
git -C "$MAIN" branch -d <branch>
git -C "$MAIN" worktree prune
```

If a worktree folder was deleted by hand, `git -C "$MAIN" worktree prune` clears the stale entry. Never leave a live worktree outside the main checkout: the host will not find it and the sandbox cannot see where it came from.
