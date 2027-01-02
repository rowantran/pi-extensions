import { Button, Stack } from "@earendil-works/elanor-react";
import type { MessagesOf, Translator } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	ErrorLine,
	InputRow,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { ProjectConfigKind, type ProjectPatch, type ProjectSandboxState } from "./contract.ts";
import { messages } from "./messages.ts";
import {
	hostValues,
	isFullPath,
	isHostPattern,
	MountEditor,
	MountValues,
	mountDrafts,
	mountValues,
	type MountDraft,
} from "./settings-common.tsx";

/** What the project sandbox Settings part reads. */
export const PROJECT_READ = ["project"] as const;

/** The project's sandbox settings and actions. */
export function ProjectSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof ProjectConfigKind, typeof PROJECT_READ>) {
	const { t } = useMessages(messages);
	const state = held.data.project;
	const edit = readOnly ? undefined : held.can.edit;
	if (edit === undefined) {
		return (
			<Stack align="stretch" gap="small">
				<RowNote>{t("projectNote")}</RowNote>
				<ProjectValues state={state} />
			</Stack>
		);
	}
	return <ProjectEditor state={state} edit={edit} />;
}

function ProjectValues({ state }: { readonly state: ProjectSandboxState }) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowList>
				<ValueRow label={t("status")} value={state.enabled ? t("statusEnabled") : t("statusDisabled")} />
				{state.sandbox === "" ? null : <ValueRow label={t("sandbox")} value={state.sandbox} />}
				{state.hostFolder === "" ? null : (
					<ValueRow label={t("projectFolder")} value={state.hostFolder} />
				)}
				{state.guestFolder === "" ? null : (
					<ValueRow label={t("guestFolder")} value={state.guestFolder} />
				)}
			</RowList>
			{state.problem === null ? null : <ErrorLine text={t("problem", state.problem)} />}
			<RowHeading>{t("extraMountsHeading")}</RowHeading>
			<MountValues mounts={state.extraMounts} />
			<RowHeading>{t("overridesHeading")}</RowHeading>
			<RowList>
				<ValueRow
					label={t("allowedHosts")}
					value={
						state.allowedHosts === null
							? t("defaultHosts")
							: state.allowedHosts.length === 0
								? t("noHosts")
								: state.allowedHosts.join(", ")
					}
				/>
				<ValueRow
					label={t("memory")}
					value={state.memory === null ? t("usingDefaults") : String(state.memory)}
				/>
				<ValueRow
					label={t("cpus")}
					value={state.cpus === null ? t("usingDefaults") : String(state.cpus)}
				/>
				<ValueRow
					label={t("disk")}
					value={state.disk === null ? t("usingDefaults") : String(state.disk)}
				/>
				<ValueRow
					label={t("idleMinutes")}
					value={state.idleMinutes === null ? t("usingDefaults") : String(state.idleMinutes)}
				/>
			</RowList>
		</>
	);
}

type ProjectDraft = {
	hostFolder: string;
	guestFolder: string;
	extraMounts: MountDraft[];
	overrideHosts: boolean;
	hosts: string;
	memory: string;
	cpus: string;
	disk: string;
	idleMinutes: string;
};

function draftOf(state: ProjectSandboxState): ProjectDraft {
	return {
		hostFolder: state.hostFolder,
		guestFolder: state.guestFolder,
		extraMounts: mountDrafts(state.extraMounts),
		overrideHosts: state.allowedHosts !== null,
		hosts: (state.allowedHosts ?? []).join(", "),
		memory: state.memory === null ? "" : String(state.memory),
		cpus: state.cpus === null ? "" : String(state.cpus),
		disk: state.disk === null ? "" : String(state.disk),
		idleMinutes: state.idleMinutes === null ? "" : String(state.idleMinutes),
	};
}

type Translate = Translator<typeof messages.namespace, MessagesOf<typeof messages>>;

function integerIn(text: string, min: number, max: number): number | undefined | null {
	const trimmed = text.trim();
	if (trimmed === "") return null;
	if (!/^[0-9]+$/u.test(trimmed)) return undefined;
	const value = Number(trimmed);
	return Number.isInteger(value) && value >= min && value <= max ? value : undefined;
}

function parseProject(
	draft: ProjectDraft,
	t: Translate,
): { readonly patch?: ProjectPatch; readonly problem?: string } {
	const hostFolder = draft.hostFolder.trim();
	if (hostFolder !== "" && !isFullPath(hostFolder)) return { problem: t("pathInvalid") };
	const guestFolder = draft.guestFolder.trim();
	if (guestFolder !== "" && !isFullPath(guestFolder)) return { problem: t("pathInvalid") };
	const extraMounts = mountValues(draft.extraMounts);
	for (const mount of extraMounts) {
		if (!isFullPath(mount.host) || !isFullPath(mount.guest)) return { problem: t("pathInvalid") };
	}
	let allowedHosts: string[] | null = null;
	if (draft.overrideHosts) {
		allowedHosts = hostValues(draft.hosts);
		if (allowedHosts.length > 200 || allowedHosts.some((host) => !isHostPattern(host))) {
			return { problem: t("hostInvalid") };
		}
	}
	const memory = integerIn(draft.memory, 256, 65_536);
	if (memory === undefined) return { problem: t("numberInvalid", 256, 65_536) };
	const cpus = integerIn(draft.cpus, 1, 64);
	if (cpus === undefined) return { problem: t("numberInvalid", 1, 64) };
	const disk = integerIn(draft.disk, 1, 1024);
	if (disk === undefined) return { problem: t("numberInvalid", 1, 1024) };
	const idleMinutes = integerIn(draft.idleMinutes, 0, 10_080);
	if (idleMinutes === undefined) return { problem: t("numberInvalid", 0, 10_080) };
	const patch: ProjectPatch = {
		...(hostFolder === "" ? {} : { hostFolder }),
		...(guestFolder === "" ? {} : { guestFolder }),
		extraMounts,
		allowedHosts,
		memory,
		cpus,
		disk,
		idleMinutes,
	};
	return { patch };
}

/** The editable project sandbox form and its actions. */
function ProjectEditor({
	state,
	edit,
}: {
	readonly state: ProjectSandboxState;
	readonly edit: Access<typeof ProjectConfigKind.contract, "edit">;
}) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	const [draft, setDraft] = useState(() => draftOf(state));
	const saved = JSON.stringify(state);
	useEffect(() => {
		setDraft(draftOf(state));
	}, [saved]);
	const parsed = parseProject(draft, t);
	const patch = parsed.patch;
	const busy = action.pending;
	const save = () => {
		if (patch !== undefined && !busy) void action.run((ctx) => edit.configure(patch, ctx));
	};
	const enable = () => {
		if (patch === undefined || busy) return;
		void action.run(async (ctx) => {
			await edit.configure(patch, ctx);
			return edit.enable({}, ctx);
		});
	};
	return (
		<Stack align="stretch" gap="small">
			<RowNote>{t("projectNote")}</RowNote>
			<RowList>
				<ValueRow label={t("status")} value={state.enabled ? t("statusEnabled") : t("statusDisabled")} />
				{state.sandbox === "" ? null : <ValueRow label={t("sandbox")} value={state.sandbox} />}
			</RowList>
			{state.problem === null ? null : <ErrorLine text={t("problem", state.problem)} />}
			<RowList>
				<InputRow
					data={{ "data-project-host": "" }}
					label={t("projectFolder")}
					onChange={(hostFolder) => setDraft((old) => ({ ...old, hostFolder }))}
					placeholder={t("projectFolderPlaceholder")}
					value={draft.hostFolder}
				/>
				<InputRow
					data={{ "data-project-guest": "" }}
					label={t("guestFolder")}
					onChange={(guestFolder) => setDraft((old) => ({ ...old, guestFolder }))}
					placeholder={t("projectGuestPlaceholder")}
					value={draft.guestFolder}
				/>
			</RowList>
			<RowHeading>{t("extraMountsHeading")}</RowHeading>
			<RowNote>{t("projectMountsNote")}</RowNote>
			<MountEditor
				disabled={busy}
				mounts={draft.extraMounts}
				onChange={(extraMounts) => setDraft((old) => ({ ...old, extraMounts }))}
			/>
			<RowHeading>{t("overridesHeading")}</RowHeading>
			<RowNote>{t("overridesNote")}</RowNote>
			<RowList>
				<SwitchRow
					checked={draft.overrideHosts}
					data={{ "data-project-override-hosts": "" }}
					disabled={busy}
					label={t("overrideHosts")}
					onChange={(overrideHosts) => setDraft((old) => ({ ...old, overrideHosts }))}
				/>
			</RowList>
			{draft.overrideHosts ? (
				<RowList>
					<InputRow
						data={{ "data-project-hosts": "" }}
						description={t("allowedHostsHint")}
						label={t("allowedHosts")}
						onChange={(hosts) => setDraft((old) => ({ ...old, hosts }))}
						placeholder="github.com, registry.npmjs.org"
						value={draft.hosts}
					/>
				</RowList>
			) : null}
			<RowList>
				<InputRow
					data={{ "data-project-memory": "" }}
					label={t("memory")}
					onChange={(memory) => setDraft((old) => ({ ...old, memory }))}
					placeholder={t("defaultPlaceholder")}
					value={draft.memory}
				/>
				<InputRow
					data={{ "data-project-cpus": "" }}
					label={t("cpus")}
					onChange={(cpus) => setDraft((old) => ({ ...old, cpus }))}
					placeholder={t("defaultPlaceholder")}
					value={draft.cpus}
				/>
				<InputRow
					data={{ "data-project-disk": "" }}
					label={t("disk")}
					onChange={(disk) => setDraft((old) => ({ ...old, disk }))}
					placeholder={t("defaultPlaceholder")}
					value={draft.disk}
				/>
				<InputRow
					data={{ "data-project-idle": "" }}
					label={t("idleMinutes")}
					onChange={(idleMinutes) => setDraft((old) => ({ ...old, idleMinutes }))}
					placeholder={t("defaultPlaceholder")}
					value={draft.idleMinutes}
				/>
			</RowList>
			<ErrorLine text={parsed.problem ?? action.error} />
			<Stack direction="row" gap="small" align="end">
				{state.enabled ? (
					<>
						<Button
							data-project-save=""
							disabled={busy || patch === undefined}
							hierarchy="secondary"
							pending={busy}
							onClick={save}
						>
							{t("saveAndSync")}
						</Button>
						<Button
							data-project-sync=""
							disabled={busy}
							hierarchy="secondary"
							onClick={() => {
								if (!busy) void action.run((ctx) => edit.sync({}, ctx));
							}}
						>
							{t("syncNow")}
						</Button>
						<Button
							data-project-disable=""
							disabled={busy}
							hierarchy="secondary"
							onClick={() => {
								if (!busy) void action.run((ctx) => edit.disable({}, ctx));
							}}
						>
							{t("disableSandbox")}
						</Button>
					</>
				) : (
					<>
						<Button
							data-project-save=""
							disabled={busy || patch === undefined}
							hierarchy="secondary"
							onClick={save}
						>
							{t("save")}
						</Button>
						<Button
							data-project-enable=""
							disabled={busy || patch === undefined}
							pending={busy}
							onClick={enable}
						>
							{t("sandboxProject")}
						</Button>
					</>
				)}
			</Stack>
		</Stack>
	);
}
