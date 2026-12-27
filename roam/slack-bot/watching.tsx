// The thread a session watches, beside Pi Roam's Subagents above the message box. A press opens it in Slack.
//
// Pi Roam has no place for a plugin there, so this is a part of the composer's footer that draws nothing in it and puts
// its chip in the Subagents row. That row shows while it holds a `data-subagents-bar`, which the chip's own box is.

import { Chip } from "@earendil-works/elanor-react";
import { createPortal, ForumIcon, useMessages, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useState } from "react";
import { SlackBot, type Watch } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./watching.module.css";

const READ = ["watches"] as const;

type BotThing = Parameters<typeof useThing<typeof SlackBot>>[2];

export function Watching({ where }: ComposerButtonProps) {
	const things = useThings(where.workspace, { kind: SlackBot });
	const thing = things.kind === "ready" ? things.rows.at(-1)?.thing : undefined;
	if (thing === undefined || where.session === undefined) return null;
	return <WatchingOf where={where} thing={thing as BotThing} />;
}

function WatchingOf({ where, thing }: Pick<ComposerButtonProps, "where"> & { readonly thing: BotThing }) {
	const hold = useThing(SlackBot, where.workspace, thing, READ);
	if (hold.kind !== "ready") return null;
	const watches = hold.held.data.watches.filter((watch) => watch.session === where.session);
	const first = watches[0];
	return first === undefined ? null : <WatchChip count={watches.length} first={first} />;
}

function WatchChip({ first, count }: { readonly first: Watch; readonly count: number }) {
	const { t } = useMessages(messages);
	const [footer, setFooter] = useState<HTMLElement | null>(null);
	const row = useSubagentsRow(footer);
	const open = () => window.open(first.permalink, "_blank", "noopener");
	const thread = count === 1 ? first.channelName : t("threads", count);
	const chip = (
		<div className={styles.watching} data-slack-watching="" data-subagents-bar="">
			<Chip.Root
				className={styles.chip}
				render={
					<button
						aria-label={t("open", thread)}
						disabled={first.permalink === ""}
						onClick={open}
						title={first.label}
						type="button"
					/>
				}
				variant="soft"
			>
				<Chip.Icon>
					<ForumIcon />
				</Chip.Icon>
				<Chip.Label>
					{t("slack")}
					<span className={styles.thread}>{thread}</span>
				</Chip.Label>
			</Chip.Root>
		</div>
	);
	return (
		<>
			<span hidden ref={setFooter} />
			{row === undefined ? null : createPortal(chip, row)}
		</>
	);
}

/**
 * Where the chip goes: in the subagents' own row while there are any, else in the place that row has. None in a
 * subagent's tab, which has no such place.
 */
function useSubagentsRow(footer: HTMLElement | null): Element | undefined {
	const [row, setRow] = useState<Element>();
	useLayoutEffect(() => {
		const line = footer?.closest("[data-main-foot]")?.querySelector<HTMLElement>(':scope > [class*="coding_dockLine"]');
		const place = line?.firstElementChild;
		if (line == null || place == null) return;
		const find = () =>
			setRow(place.querySelector(":scope > [data-subagents-bar]:not([data-slack-watching])") ?? place);
		find();
		const changes = new MutationObserver(find);
		changes.observe(place, { childList: true });
		// The transcript leaves room for one line under its last row, so two need theirs.
		const conversation = line.closest<HTMLElement>('[class*="coding_conversation"]');
		const sizes = new ResizeObserver(() =>
			conversation?.style.setProperty(
				"--transcript-dock-overlap",
				`calc(max(${line.offsetHeight}px, var(--semantic-dimension-size-small)) + 2 * var(--semantic-dimension-space-gap-small))`,
			),
		);
		sizes.observe(line);
		return () => {
			changes.disconnect();
			sizes.disconnect();
			conversation?.style.removeProperty("--transcript-dock-overlap");
			setRow(undefined);
		};
	}, [footer]);
	return row;
}
