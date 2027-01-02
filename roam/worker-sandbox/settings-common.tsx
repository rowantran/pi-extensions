import { Button, Stack } from "@earendil-works/elanor-react";
import type { Mount } from "badlogic-gondolin/contract";
import {
	InputRow,
	RowList,
	RowNote,
	SwitchRow,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";

/** A mount as the form edits it: text fields may hold an incomplete path. */
export type MountDraft = {
	host: string;
	guest: string;
	writable: boolean;
};

/** What a mount row edit takes. */
export type MountChange = (next: MountDraft[]) => void;

/** Whether `path` is a full path the sandbox accepts. */
export function isFullPath(path: string): boolean {
	return path.length >= 1 && path.length <= 4096 && /^\/[^\x00-\x1f\x7f]*$/.test(path);
}

/** Whether `host` is a host pattern the sandbox accepts. */
export function isHostPattern(host: string): boolean {
	return host.length >= 1 && host.length <= 253 && /^[A-Za-z0-9*._:[\]-]+$/.test(host);
}

/** Mounts as form drafts. */
export function mountDrafts(mounts: readonly Mount[]): MountDraft[] {
	return mounts.map((mount) => ({ host: mount.host, guest: mount.guest, writable: mount.writable }));
}

/** Drafts as paths: each row's trimmed host and guest. */
export function mountValues(drafts: readonly MountDraft[]): Mount[] {
	return drafts.map((draft) => ({
		host: draft.host.trim(),
		guest: draft.guest.trim(),
		writable: draft.writable,
	}));
}

/** Host names from a comma- or space-separated field. */
export function hostValues(text: string): string[] {
	return text
		.split(/[\s,]+/u)
		.map((host) => host.trim())
		.filter((host) => host !== "");
}

/** The shared editor for a list of extra folders. */
export function MountEditor({
	mounts,
	onChange,
	disabled,
}: {
	readonly mounts: readonly MountDraft[];
	readonly onChange: MountChange;
	readonly disabled: boolean;
}) {
	const { t } = useMessages(messages);
	const update = (index: number, patch: Partial<MountDraft>) =>
		onChange(mounts.map((mount, at) => (at === index ? { ...mount, ...patch } : mount)));
	return (
		<Stack align="stretch" gap="small">
			{mounts.length === 0 ? <RowNote>{t("noMounts")}</RowNote> : null}
			{mounts.map((mount, index) => (
				<Stack key={index} align="stretch" gap="xxSmall" data-mount-row={String(index)}>
					<RowList>
						<InputRow
							data={{ "data-mount-host": String(index) }}
							label={t("hostFolder")}
							onChange={(host) => update(index, { host })}
							placeholder={t("hostFolderPlaceholder")}
							value={mount.host}
						/>
						<InputRow
							data={{ "data-mount-guest": String(index) }}
							label={t("guestFolder")}
							onChange={(guest) => update(index, { guest })}
							placeholder={t("guestFolderPlaceholder")}
							value={mount.guest}
						/>
						<SwitchRow
							checked={mount.writable}
							data={{ "data-mount-writable": String(index) }}
							description={t("writableHint")}
							disabled={disabled}
							label={t("writable")}
							onChange={(writable) => update(index, { writable })}
						/>
					</RowList>
					<Stack align="end">
						<Button
							disabled={disabled}
							hierarchy="tertiary"
							onClick={() => onChange(mounts.filter((_, at) => at !== index))}
						>
							{t("removeMount")}
						</Button>
					</Stack>
				</Stack>
			))}
			<Stack align="start">
				<Button
					disabled={disabled || mounts.length >= 32}
					hierarchy="secondary"
					onClick={() => onChange([...mounts, { host: "", guest: "", writable: false }])}
				>
					{t("addMount")}
				</Button>
			</Stack>
		</Stack>
	);
}

/** Folders as read-only rows. */
export function MountValues({ mounts }: { readonly mounts: readonly Mount[] }) {
	const { t } = useMessages(messages);
	if (mounts.length === 0) return <RowNote>{t("noMounts")}</RowNote>;
	return (
		<RowList>
			{mounts.map((mount, index) => (
				<ValueRow
					key={`${mount.host} ${mount.guest} ${index}`}
					label={mount.host}
					value={`${mount.guest} · ${mount.writable ? t("readWrite") : t("readOnlyMount")}`}
				/>
			))}
		</RowList>
	);
}
