// The project sandbox addon in a real Pi Roam server with Gondolin's VM backend: enabling a project creates a
// sandbox with merged mounts, points the project's Session defaults at it, syncs project and global changes,
// preserves secrets, records problems, and turning it off restores the location. Needs /dev/kvm (skipped without
// it) and the first run downloads Gondolin's image. Run with `npm run test:roam`.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { accessSync, constants } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Sandbox } from "badlogic-gondolin/contract";
import { SecretDrafts } from "../node_modules/badlogic-gondolin/own.ts";
import { DefaultsKind, ProjectConfigKind } from "../roam/worker-sandbox/contract.ts";
import { GUEST_WORKTREE_SKILL } from "../roam/worker-sandbox/config.ts";
import { worktreeSkillHost } from "../roam/worker-sandbox/worktree-skill.ts";

/** Whether this machine runs VMs (krun needs /dev/kvm read and write). */
function runsVms() {
	if (process.env.GONDOLIN_TESTS === "0" || process.platform !== "linux") return false;
	try {
		accessSync("/dev/kvm", constants.R_OK | constants.W_OK);
		return true;
	} catch {
		return false;
	}
}

const skip = runsVms() ? false : "no VM backend here (/dev/kvm)";

test("a project sandbox merges folders, moves the project, syncs and preserves secrets", { skip, timeout: 600_000 }, async () => {
	// 1. Create temporary project/extra/outside folders and start a real Pi Roam server with this plugin and Gondolin.
	const repo = process.cwd();
	const projectFolder = await mkdtemp(join(tmpdir(), "worker-sandbox-project-"));
	const extraFolder = await mkdtemp(join(tmpdir(), "worker-sandbox-extra-"));
	const extra2Folder = await mkdtemp(join(tmpdir(), "worker-sandbox-extra2-"));
	const outsideFolder = await mkdtemp(join(tmpdir(), "worker-sandbox-outside-"));
	const dataFolder = await mkdtemp(join(tmpdir(), "worker-sandbox-data-"));
	const previousDataHome = process.env.XDG_DATA_HOME;
	process.env.XDG_DATA_HOME = dataFolder;
	const skillFolder = worktreeSkillHost();
	const skillMount = { host: skillFolder, guest: GUEST_WORKTREE_SKILL, writable: false };
	let srv;
	try {
		srv = await testServer(
			{ plugins: [repo, join(repo, "node_modules/badlogic-gondolin")] },
			context,
		);
		// 2. Verify the web facet builds and is served in the page's plugin bundle.
		const page = await fetch(`http://127.0.0.1:${srv.port}/`);
		assert.equal(page.status, 200);
		const html = await page.text();
		const script = html.match(/<script[^>]+src="(\/_chord\/web\/plugins\.[^"]+\.js)"/)?.[1];
		assert.ok(script);
		const bundle = await fetch(`http://127.0.0.1:${srv.port}${script}`);
		assert.equal(bundle.status, 200);
		assert.match(await bundle.text(), /worker-sandbox/);

		// 3. Act as the owner and verify the seeded global defaults start from Gondolin's defaults (2 GiB memory).
		const me = await owner(srv, context);
		const as = async (fn) => (await srv.client(me, context)).root(fn, context);

		const ids = await srv.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const defaultsId = await until(
				(await ctx.get(OneThing, { kind: DefaultsKind.name })).thing,
				(id) => id !== "",
				within("sandbox defaults seed", context),
			);
			const defaults = await ctx.get(DefaultsKind.contract, { workspace: pi, thing: defaultsId });
			assert.equal(defaults.config.value.memory, 2048);
			// 4. Create a project in the project folder with a sandbox config thing, and locate its Session defaults.
			const { workspace: project } = await makeWorkspace(
				things,
				Project,
				{
					workspace: pi,
					name: "Sandbox probe",
					input: { folder: projectFolder },
					by: { kind: "person", person: me.person },
				},
				ctx,
			);
			const { thing: config } = await makeThing(
				things,
				ProjectConfigKind,
				{
					workspace: project,
					name: "Project sandbox",
					input: {},
					by: { kind: "person", person: me.person },
				},
				ctx,
			);
			const listed = await ctx.get(ThingsList, {
				workspace: project,
				kind: SessionDefaultsKind.name,
				from: "",
			});
			const watching = await listed.list.watch(ctx);
			const row = watching.value.rows.findLast((each) => !each.hidden);
			await watching.stop();
			assert.ok(row);
			const defaultsThing = idOf(SessionDefaultsKind, row);
			assert.ok(defaultsThing);
			return { pi, project, config, defaultsId, sessionDefaults: defaultsThing };
		}, context);

		const { pi, project, config, defaultsId, sessionDefaults: defaultsThing } = ids;
		const withProject = (fn) =>
			srv.host.root(async (ctx) => {
				const ref = await ctx.get(ProjectConfigKind.contract, { workspace: project, thing: config });
				return fn(ref, ctx);
			}, context);

		// 5. Configure a project extra folder before enabling: it is saved while the sandbox stays disabled.
		const configured = await withProject((ref, ctx) =>
			ref.configure({ extraMounts: [{ host: extraFolder, guest: "/extra", writable: false }] }, ctx),
		);
		assert.equal(configured.enabled, false);
		assert.equal(configured.problem, null);

		// 6. Enable the sandbox in /workspace/app, verify merged mounts, and check Session defaults moved to the sandbox.
		const enabled = await withProject((ref, ctx) => ref.enable({ guestFolder: "/workspace/app" }, ctx));
		assert.equal(enabled.enabled, true);
		assert.equal(enabled.problem, null);
		assert.equal(enabled.hostFolder, projectFolder);
		assert.equal(enabled.guestFolder, "/workspace/app");
		assert.ok(enabled.sandbox !== "");

		const settingsOf = () =>
			srv.host.root(
				async (ctx) =>
					(await ctx.get(Sandbox.contract, { workspace: project, thing: enabled.sandbox })).settings
						.value,
				context,
			);
		const locationOf = () =>
			srv.host.root(async (ctx) => {
				const defaults = await ctx.get(SessionDefaultsKind.contract, {
					workspace: project,
					thing: defaultsThing,
				});
				return defaults.defaults.value.location;
			}, context);

		assert.deepEqual(
			(await settingsOf()).mounts,
			[
				{ host: projectFolder, guest: "/workspace/app", writable: true },
				{ host: extraFolder, guest: "/extra", writable: false },
				skillMount,
			],
		);
		assert.deepEqual(await locationOf(), {
			kind: "folder",
			location: { machine: enabled.sandbox, folder: "/workspace/app" },
		});

		// 7. Use the VM to run a command and verify it works and the guest is Linux.
		const tried = await as(async (ctx) => {
			const held = withTicks(
				await ctx.get(Sandbox.contract, { workspace: project, thing: enabled.sandbox }),
				"edit",
			);
			assert.ok(held);
			return held.tryIt(ctx);
		});
		assert.equal(tried.exitCode, 0);
		assert.match(tried.output, /Linux/);

		// 8. Verify the guest sees mounted files, has no other host mounts, and cannot find or change outside host files.
		const sentinel = `worker-sandbox-sentinel-${randomUUID()}`;
		const outsideFile = join(outsideFolder, "host-only.txt");
		const outsideNew = join(outsideFolder, "guest-created.txt");
		const mountedFile = join(projectFolder, "project.txt");
		await writeFile(outsideFile, `${sentinel}\n`);
		await writeFile(mountedFile, "project-shared\n");
		const checked = await srv.host.root(async (ctx) => {
			const keep = await srv.host.registry(MachineConnections, ctx);
			const host = await reachMachine(await ctx.get(Things, {}), keep.value, project, enabled.sandbox, ctx);
			assert.ok(host !== undefined);
			const mounted = await host.env.readTextFile("/workspace/app/project.txt", ctx);
			const outsideRead = await host.env.readTextFile(outsideFile, ctx);
			const skill = await host.env.readTextFile(`${GUEST_WORKTREE_SKILL}/SKILL.md`, ctx);
			const mounts = await host.env.readTextFile("/proc/mounts", ctx);
			const scannedLines = [];
			const scan = await host.env.exec(
				[
					"rg",
					"--no-messages",
					"--hidden",
					"--no-ignore",
					"--fixed-strings",
					"--files-with-matches",
					"--glob",
					"!proc/**",
					"--glob",
					"!sys/**",
					"--glob",
					"!dev/**",
					"--",
					sentinel,
					"/",
				],
				{ cwd: "/", onOutput: (text) => void scannedLines.push(text), timeout: 30_000 },
				ctx,
			);
			// Guest writes to these paths may create files in the guest's own filesystem, but must not touch the host.
			await host.env.writeFile(outsideFile, "tampered\n", ctx);
			await host.env.writeFile(outsideNew, "tampered\n", ctx);
			return { mounted, outsideRead, skill, mounts, scan, scannedLines };
		}, context);
		assert.ok(checked.mounted.ok);
		assert.equal(checked.mounted.value, "project-shared\n");
		assert.equal(checked.outsideRead.ok, false, "an unmounted host file is not readable in the guest");
		assert.ok(checked.skill.ok);
		assert.match(checked.skill.value, /name: worktrees-in-sandbox/);
		assert.ok(checked.mounts.ok);
		const guestMounts = checked.mounts.value
			.trim()
			.split("\n")
			.map((line) => line.trim().split(/\s+/))
			.filter((parts) => parts[2] === "virtiofs")
			.map((parts) => parts[1]);
		const expectedGuestMounts = ["/workspace/app", "/extra", GUEST_WORKTREE_SKILL];
		const gondolinInternalMounts = new Set(["/data", "/etc/gondolin", "/etc/gondolin/mitm", "/opt/pi-roam"]);
		for (const target of expectedGuestMounts) {
			assert.ok(guestMounts.includes(target), `guest mount ${target} is visible in /proc/mounts`);
		}
		assert.deepEqual(
			guestMounts.filter((target) => !expectedGuestMounts.includes(target) && !gondolinInternalMounts.has(target)),
			[],
			"the guest has no host mounts besides the configured ones and Gondolin's own runtime mounts",
		);
		assert.ok(checked.scan.ok);
		assert.equal(
			checked.scan.value.exitCode,
			1,
			`the outside sentinel must not appear anywhere in the guest: ${checked.scannedLines.join("")}`,
		);
		assert.equal(await readFile(outsideFile, "utf8"), `${sentinel}\n`);
		await assert.rejects(readFile(outsideNew), "the guest did not create a file on the host outside its mounts");

		// 9. Wait for Pi's secrets vault, stage a secret value, and add it to the sandbox as a person.
		await srv.host.get(OneThing, { kind: "pi.secrets.file" }, context);
		await until(
			(await srv.host.get(OneThing, { kind: "pi.secrets.file" }, context)).thing,
			(id) => id !== "",
			within("secrets vault", context),
		);
		const handle = await as(async (ctx) => {
			const drafts = await ctx.get(SecretDrafts, {});
			return (await drafts.stage({ value: "s3cret-value" }, ctx)).handle;
		});
		await as(async (ctx) => {
			const held = withTicks(
				await ctx.get(Sandbox.contract, { workspace: project, thing: enabled.sandbox }),
				"edit",
			);
			assert.ok(held);
			await held.configure(
				{
					settings: {
						...held.settings.value,
						secrets: [{ name: "API_TOKEN", hosts: ["example.com"], value: { kind: "staged", handle } }],
					},
				},
				ctx,
			);
		});
		// 10. Reconfigure the project's extras and verify the mounts update while the secret is preserved.
		const withExtra2 = await withProject((ref, ctx) =>
			ref.configure({ extraMounts: [{ host: extra2Folder, guest: "/extra2", writable: true }] }, ctx),
		);
		assert.equal(withExtra2.problem, null);
		let settings = await settingsOf();
		assert.deepEqual(
			settings.mounts,
			[
				{ host: projectFolder, guest: "/workspace/app", writable: true },
				{ host: extra2Folder, guest: "/extra2", writable: true },
				skillMount,
			],
		);
		assert.deepEqual(
			settings.secrets.map(({ name, hosts }) => ({ name, hosts })),
			[{ name: "API_TOKEN", hosts: ["example.com"] }],
		);

		// 11. Change the global defaults and verify every enabled project resyncs, preserving secrets and location.
		await srv.host.root(async (ctx) => {
			const defaultsRef = await ctx.get(DefaultsKind.contract, { workspace: pi, thing: defaultsId });
			await defaultsRef.configure(
				{ memory: 3072, mounts: [{ host: projectFolder, guest: "/ro", writable: false }] },
				ctx,
			);
		}, context);
		settings = await settingsOf();
		assert.equal(settings.memory, 3072);
		assert.deepEqual(
			settings.mounts,
			[
				{ host: projectFolder, guest: "/workspace/app", writable: true },
				{ host: projectFolder, guest: "/ro", writable: false },
				{ host: extra2Folder, guest: "/extra2", writable: true },
				skillMount,
			],
		);
		assert.deepEqual(
			settings.secrets.map(({ name, hosts }) => ({ name, hosts })),
			[{ name: "API_TOKEN", hosts: ["example.com"] }],
		);
		assert.deepEqual(await locationOf(), {
			kind: "folder",
			location: { machine: enabled.sandbox, folder: "/workspace/app" },
		});

		// 12. Break the config with a missing extra folder, verify the problem is recorded, then fix it.
		const broken = await withProject((ref, ctx) =>
			ref.configure(
				{ extraMounts: [{ host: "/no/such/worker-sandbox-folder", guest: "/broken", writable: false }] },
				ctx,
			),
		);
		assert.equal(broken.enabled, true);
		assert.match(broken.problem ?? "", /missing/);
		const fixed = await withProject((ref, ctx) => ref.configure({ extraMounts: [] }, ctx));
		assert.equal(fixed.problem, null);

		// 13. Turn the sandbox off, verify Session defaults return to This device and its host folder, and check for errors.
		const disabled = await withProject((ref, ctx) => ref.disable({}, ctx));
		assert.equal(disabled.enabled, false);
		assert.equal(disabled.problem, null);
		const restored = await locationOf();
		assert.equal(restored.kind, "folder");
		assert.notEqual(restored.location.machine, enabled.sandbox);
		assert.equal(restored.location.folder, projectFolder);
		const ourErrors = srv.errors.filter((each) => JSON.stringify(each).includes("roam/worker-sandbox"));
		assert.deepEqual(ourErrors, []);
		assert.deepEqual(srv.pageErrors, []);
	} finally {
		// 14. Clean up the test server and temporary folders.
		if (srv) await srv.close(context).catch((error) => console.error("close error", error));
		await rm(projectFolder, { recursive: true, force: true });
		await rm(extraFolder, { recursive: true, force: true });
		await rm(extra2Folder, { recursive: true, force: true });
		await rm(outsideFolder, { recursive: true, force: true });
		await rm(dataFolder, { recursive: true, force: true });
		if (previousDataHome === undefined) delete process.env.XDG_DATA_HOME;
		else process.env.XDG_DATA_HOME = previousDataHome;
	}
});
