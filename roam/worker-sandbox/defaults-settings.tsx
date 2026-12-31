import { Button, Stack } from "@earendil-works/elanor-react";
import type { MessagesOf, Translator } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	ErrorLine,
	InputRow,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { DefaultsKind, type DefaultsPatch, type SandboxDefaults } from "./contract.ts";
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

/** What the defaults Settings part reads. */
export const DEFAULTS_READ = ["config"] as const;

/** The global sandbox defaults in a Settings face. */
export function DefaultsSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof DefaultsKind, typeof DEFAULTS_READ>) {
	const { t } = useMessages(messages);
	const config = held.data.config;
	const edit = readOnly ? undefined : held.can.edit;
	if (edit === undefined) {
		return (
			<Stack align="stretch" gap="small">
				<RowNote>{t("defaultsNote")}</RowNote>
				<DefaultsValues config={config} />
			</Stack>
		);
	}
	return <DefaultsEditor config={config} edit={edit} />;
}

/** Defaults as read-only rows. */
function DefaultsValues({ config }: { readonly config: SandboxDefaults }) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowHeading>{t("mountsHeading")}</RowHeading>
			<MountValues mounts={config.mounts} />
			<RowHeading>{t("allowedHosts")}</RowHeading>
			{config.allowedHosts.length === 0 ? (
				<RowNote>{t("noHosts")}</RowNote>
			) : (
				<RowNote>{config.allowedHosts.join(", ")}</RowNote>
			)}
			<RowList>
				<ValueRow label={t("memory")} value={String(config.memory)} />
				<ValueRow label={t("cpus")} value={String(config.cpus)} />
				<ValueRow label={t("disk")} value={String(config.disk)} />
				<ValueRow label={t("idleMinutes")} value={String(config.idleMinutes)} />
			</RowList>
		</>
	);
}

type DefaultsDraft = {
	mounts: MountDraft[];
	hosts: string;
	memory: string;
	cpus: string;
	disk: string;
	idleMinutes: string;
};

function draftOf(config: SandboxDefaults): DefaultsDraft {
	return {
		mounts: mountDrafts(config.mounts),
		hosts: config.allowedHosts.join(", "),
		memory: String(config.memory),
		cpus: String(config.cpus),
		disk: String(config.disk),
		idleMinutes: String(config.idleMinutes),
	};
}

type Translate = Translator<typeof messages.namespace, MessagesOf<typeof messages>>;

function integer(text: string, min: number, max: number): number | undefined {
	if (!/^[0-9]+$/u.test(text.trim())) return undefined;
	const value = Number(text.trim());
	return Number.isInteger(value) && value >= min && value <= max ? value : undefined;
}

function parseDefaults(
	draft: DefaultsDraft,
	t: Translate,
): { readonly patch?: DefaultsPatch; readonly problem?: string } {
	const mounts = mountValues(draft.mounts);
	for (const mount of mounts) {
		if (!isFullPath(mount.host) || !isFullPath(mount.guest)) return { problem: t("pathInvalid") };
	}
	const hosts = hostValues(draft.hosts);
	if (hosts.length > 200 || hosts.some((host) => !isHostPattern(host))) return { problem: t("hostInvalid") };
	const memory = integer(draft.memory, 256, 65_536);
	if (memory === undefined) return { problem: t("numberInvalid", 256, 65_536) };
	const cpus = integer(draft.cpus, 1, 64);
	if (cpus === undefined) return { problem: t("numberInvalid", 1, 64) };
	const disk = integer(draft.disk, 1, 1024);
	if (disk === undefined) return { problem: t("numberInvalid", 1, 1024) };
	const idleMinutes = integer(draft.idleMinutes, 0, 10_080);
	if (idleMinutes === undefined) return { problem: t("numberInvalid", 0, 10_080) };
	return { patch: { mounts, allowedHosts: hosts, memory, cpus, disk, idleMinutes } };
}

/** The editable defaults form: one Save sends the whole value. */
function DefaultsEditor({
	config,
	edit,
}: {
	readonly config: SandboxDefaults;
	readonly edit: Access<typeof DefaultsKind.contract, "edit">;
}) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	const [draft, setDraft] = useState(() => draftOf(config));
	const saved = JSON.stringify(config);
	useEffect(() => {
		setDraft(draftOf(config));
	}, [saved]);
	const parsed = parseDefaults(draft, t);
	return (
		<Stack align="stretch" gap="small">
			<RowNote>{t("defaultsNote")}</RowNote>
			<RowHeading>{t("mountsHeading")}</RowHeading>
			<RowNote>{t("mountsNote")}</RowNote>
			<MountEditor
				disabled={action.pending}
				mounts={draft.mounts}
				onChange={(mounts) => setDraft((old) => ({ ...old, mounts }))}
			/>
			<RowList>
				<InputRow
					data={{ "data-defaults-hosts": "" }}
					description={t("allowedHostsHint")}
					label={t("allowedHosts")}
					onChange={(hosts) => setDraft((old) => ({ ...old, hosts }))}
					placeholder="github.com, registry.npmjs.org"
					value={draft.hosts}
				/>
				<InputRow
					data={{ "data-defaults-memory": "" }}
					label={t("memory")}
					onChange={(memory) => setDraft((old) => ({ ...old, memory }))}
					value={draft.memory}
				/>
				<InputRow
					data={{ "data-defaults-cpus": "" }}
					label={t("cpus")}
					onChange={(cpus) => setDraft((old) => ({ ...old, cpus }))}
					value={draft.cpus}
				/>
				<InputRow
					data={{ "data-defaults-disk": "" }}
					label={t("disk")}
					onChange={(disk) => setDraft((old) => ({ ...old, disk }))}
					value={draft.disk}
				/>
				<InputRow
					data={{ "data-defaults-idle": "" }}
					label={t("idleMinutes")}
					onChange={(idleMinutes) => setDraft((old) => ({ ...old, idleMinutes }))}
					value={draft.idleMinutes}
				/>
			</RowList>
			<ErrorLine text={parsed.problem ?? action.error} />
			<Stack align="end">
				<Button
					data-defaults-save=""
					disabled={action.pending || parsed.patch === undefined}
					pending={action.pending}
					onClick={() => {
						if (parsed.patch !== undefined) void action.run((ctx) => edit.configure(parsed.patch!, ctx));
					}}
				>
					{t("save")}
				</Button>
			</Stack>
		</Stack>
	);
}
