// The Slack bot on the page: its Settings (every watched thread) and the thread a session watches, above
// its message box.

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
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { AccountSettings } from "./account.tsx";
import { SlackAccount, SlackBot } from "./contract.ts";
import { messages } from "./messages.ts";
import { slackPlugin } from "./plugin.ts";
import { Watching } from "./watching.tsx";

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
