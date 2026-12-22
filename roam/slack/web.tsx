// The Slack bot on the page: its Settings (every watched thread) and a mark in the composer of a session that watches.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	ForumIcon,
	RowList,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMessages,
	useThing,
	useThings,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { AccountSettings } from "./account.tsx";
import { SlackAccount, SlackBot, type Watch } from "./contract.ts";
import { messages } from "./messages.ts";
import { slackPlugin } from "./plugin.ts";

const READ = ["watches", "problem"] as const;

export default defineFacet((_host, self) => {
	thingPage(self, SlackBot, {
		title: messages.message("kindTitle"),
		icon: ForumIcon,
		views: [],
		configuration: true,
		settings: { component: Settings, read: READ },
	});
	thingPage(self, SlackAccount, {
		title: messages.message("accountTitle"),
		icon: ForumIcon,
		views: [],
		configuration: true,
		settings: { component: AccountSettings, read: ["signedIn"] },
	});
	composerPart(self, { slot: "footer", part: slackPlugin.id("watching"), component: Watching });
	self.contribute(Translations, messages.translations);
});

function Settings({ held, readOnly }: ThingSettingsProps<typeof SlackBot, typeof READ>) {
	const { t } = useMessages(messages);
	const manage = readOnly ? undefined : held.can.manage;
	const action = useAction(held.can.manage);
	const { watches, problem } = held.data;
	return (
		<Stack align="stretch" gap="small">
			{watches.length === 0 ? <Text>{t("none")}</Text> : null}
			{watches.map((watch) => (
				<Stack key={`${watch.session} ${watch.channel} ${watch.threadTs}`} align="stretch" gap="xSmall">
					<RowList>
						<ValueRow label={watch.channelName} value={watch.label} />
					</RowList>
					<Button
						disabled={manage === undefined || action.pending}
						hierarchy="secondary"
						onClick={() =>
							void action.run((ctx) =>
								manage?.unwatch({ session: watch.session, channel: watch.channel, threadTs: watch.threadTs }, ctx),
							)
						}
					>
						{t("stop")}
					</Button>
				</Stack>
			))}
			<ErrorLine text={action.error ?? (problem === null ? undefined : t("listenerDown", problem))} />
		</Stack>
	);
}

type BotThing = Parameters<typeof useThing<typeof SlackBot>>[2];

function Watching({ where }: ComposerButtonProps) {
	const things = useThings(where.workspace, { kind: SlackBot });
	const thing = things.kind === "ready" ? things.rows.at(-1)?.thing : undefined;
	if (thing === undefined || where.session === undefined) return null;
	return <WatchingOf where={where} thing={thing as BotThing} />;
}

function WatchingOf({ where, thing }: Pick<ComposerButtonProps, "where"> & { readonly thing: BotThing }) {
	const { t } = useMessages(messages);
	const hold = useThing(SlackBot, where.workspace, thing, READ);
	if (hold.kind !== "ready") return null;
	const watches: readonly Watch[] = hold.held.data.watches.filter((watch) => watch.session === where.session);
	const first = watches[0];
	if (first === undefined) return null;
	const open = () => window.open(first.permalink, "_blank", "noopener");
	return (
		<Button aria-label={t("open")} disabled={first.permalink === ""} hierarchy="tertiary" onClick={open}>
			{t("chip", watches.length === 1 ? first.channelName : String(watches.length))}
		</Button>
	);
}
