# Project sandboxes

Gives each Pi Roam project its own Gondolin micro-VM. The project's folder is mounted read-write, with optional extra folders and global defaults for mounts, network hosts, memory, processors, disk and idle time. The addon creates the sandbox through the Gondolin plugin's contract, points the project's Session defaults at it, and keeps it in sync when the settings change.

## Use

1. Install the [Gondolin plugin](https://github.com/badlogic/pi-roam-gondolin) (`badlogic.gondolin`) in Pi Roam and turn it on. This repository's `package.json` depends on `badlogic-gondolin` for its contract. Pi Roam refuses a plugin source with an `.npmrc`, so allow npm to fetch git dependencies on the machine once (`npm config set allow-git root`) before installing this source. For local development, run `npm install --ignore-scripts --legacy-peer-deps --allow-git=root` here.
2. Open **Global → Settings** and edit **Sandbox defaults** to choose folders linked into every project sandbox, allowed hosts, memory, processors, disk size and idle minutes.
3. Open a project and add a **Project sandbox** configuration thing. Its Settings face shows extra folders linked only into that project, optional overrides for hosts and resources, and the button **Sandbox this project**.
4. New sessions in the project start on the sandbox machine and in the chosen guest folder. Existing sessions stay on their current machine. **Turn sandbox off** moves the project's Session defaults back to This device and the project's host folder.

Every project sandbox also gets the `worktrees-in-sandbox` skill as a user skill in the guest (`~/.config/pi/skills/worktrees`), so its sessions keep Git worktrees under the project checkout where the host can see them. The skill is copied from this plugin's `skills/worktrees/` to `~/.local/share/rowan.worker-sandbox/skills/worktrees` on This device (or under `$XDG_DATA_HOME`) and linked in read-only.

The first sandbox start downloads Gondolin's image (about 300 MB), and the VM backend needs KVM (`/dev/kvm`) on Linux.

## Limits

- Secrets are entered in the Gondolin sandbox's own Settings. The addon preserves existing secrets when it reconfigures a sandbox.
- All sessions in a project share one VM.
- Changing a project's sandbox settings restarts its VM when the change affects what it runs.

## Develop

`npm test` runs the fast unit tests, including `tests/roam-worker-sandbox-config.test.mjs` for the pure config rules. `npm run test:roam` runs `tests/roam-worker-sandbox.e2e.mjs`: it starts a real test Pi Roam server with the Gondolin plugin, enables a project sandbox, runs a command in the VM, checks the mounts and Session defaults, syncs project and global changes, preserves a secret and turns the sandbox off. It skips without `/dev/kvm`. It needs `@earendil-works/pi-roam` resolvable from this checkout (link an installed Pi Roam into `node_modules/@earendil-works/pi-roam` when it is not installed by npm).
