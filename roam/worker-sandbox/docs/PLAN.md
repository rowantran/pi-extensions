# Plan: a Gondolin sandbox VM per project

## Goal

Each project gets its own Linux micro-VM (Gondolin), with the project folder mounted read-write, optional extra folders read-only or read-write at the project level, and global defaults for extras and network. The agent's coding tools and terminals work in that VM, so it sees no other host folders and no secrets of This device.

Use `https://github.com/badlogic/pi-roam-gondolin` instead of building a bubblewrap worker runner.

## How a machine session works

The agent never runs on the VM. Every session's worker process still runs on Pi's server (This device): it runs the agent loop, model requests, tools and transcript store.

- A session's location is `{ machine, folder }`. A machine implements `pi.environments.machine`; the server keeps one connection per machine and gives the worker a pi-env remote execution environment for it.
- For a Gondolin sandbox, the plugin starts the micro-VM and runs a static pi-env daemon in the guest. The server relay opens channels into it. Commands, file reads and writes, and terminals run in the guest.
- The coding tools and terminals use the conversation's machine. The worker sends each tool call to the guest, gets the result, adds it to the transcript and sends the next model request. The transcript stays on This device.
- MCP servers named by URL use the guest's HTTP, so they follow the sandbox's host allow-list. Uploads are copied into the guest.

The VM needs no Pi folders or stores: just the pi-env daemon and the mounted folders.

## What Gondolin already does

- A sandbox's settings hold a `mounts` list (up to 32), each `{ host, guest, writable }`. A sandbox can link the project folder read-write and extra folders in either mode. Guest paths are editable; they can equal the host paths to keep paths transparent.
- Sandboxes are things at a place (Global, project, session), so a sandbox made at a project belongs to that project.
- Secrets stay in Pi's vault; the guest sees placeholders. The network is an explicit allow-list of hosts.
- The VM stops when idle and keeps its system disk in Pi's data folder.

What it lacks: a project's machine is fixed when the project is made (in its fixed Session defaults), and mounts are configured per sandbox by hand. Nothing creates a VM per project or merges project-level and global folder defaults.

## Addon design

New plugin in https://github.com/rowantran/pi-extensions, under `roam/worker-sandbox/` (name `rowan.worker-sandbox`). It depends on `badlogic-gondolin` (pinned in `package.json`; allowing git dependencies in npm, `npm config set allow-git root`, because Pi Roam refuses a source `.npmrc`) for its contract (`Sandbox`, `SandboxSettings`, `Mount`) and requires the `badlogic.gondolin` plugin to be installed and on.

- **Settings:** an addon config at Global (`Sandbox defaults`: default mounts read-only and read-write, allowed hosts, memory, CPU, disk, idle minutes) and a config at each project (`Project sandbox`: extra mounts and overrides), each with a Settings face.
- **Enable:** the "Sandbox this project" action on the project sandbox settings makes one Gondolin sandbox at the project place, with the project folder mounted read-write at the same guest path (or a chosen guest path), plus project extras and global defaults. It copies hosts and resource settings.
- **Wire:** the addon stores the project's host folder and sets the project's Session defaults location to `{ machine: sandbox, folder }`, so new sessions in the project start in the VM. Existing sessions do not move; the addon can move them on request.
- **Sync:** when defaults or project extras change, it calls the sandbox's `configure` with the new mounts. That restarts the VM when what it runs changes. A failed sync is recorded on the project config as its problem and cleared by the next good sync.
- **Lifecycle:** Gondolin's idle stop and kept system disk stay as they are; a deleted sandbox is recreated on demand. Turning the sandbox off moves the project's Session defaults back to This device and its host folder; the sandbox thing stays for a later enable.
- **Access checks:** server code calling Gondolin's thing methods bypasses Gondolin's own machine-rule checks, so the addon checks them itself before acting for a person (Use of This device) or an agent (Work).

## Limits

- Secret values are entered by a person in the sandbox's own Settings; server code cannot stage them. The addon preserves existing secrets when it reconfigures.
- The project's machine lives in its Session defaults. The project creation form has no hook for this, so use an explicit action or a "New sandboxed project" flow.
- All sessions in a project share one VM, like sessions on one SSH host.
- The VM backend needs KVM on Linux; the image downloads once (about 300 MB); the guest toolchain is the plugin's Alpine image, not the host's.

## Tests

`tests/roam-worker-sandbox-config.test.mjs` (in `npm test`) covers the pure config rules: patches, mount merging, and VM settings comparison. `npm run test:roam` runs `tests/roam-worker-sandbox.e2e.mjs`: it starts a real test Pi Roam server with Gondolin, enables a project sandbox, checks merged mounts, the VM command, Session defaults location, project and global sync, secret preservation, sync problems and turning the sandbox off. It skips without `/dev/kvm`.
