// The Slack sign-in's Settings: open Slack, then paste the address the browser ended on. Slack returns to the CLI
// client's registered localhost address, which on a laptop is not this Pi's machine, so nothing can catch it there.

import { Button, ButtonLink, Field, Input, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { SlackAccount } from "./contract.ts";
import { messages } from "./messages.ts";

export function AccountSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof SlackAccount, readonly ["signedIn"]>) {
	const { t } = useMessages(messages);
	const sign = readOnly ? undefined : held.can.sign;
	const action = useAction(held.can.sign);
	const [url, setUrl] = useState<string>();
	const [address, setAddress] = useState("");
	const { signedIn } = held.data;
	const start = () =>
		void action.run(async (ctx) => {
			if (sign === undefined) return;
			setUrl((await sign.start({}, ctx)).url);
			setAddress("");
		});
	const finish = () =>
		void action.run(async (ctx) => {
			if (sign === undefined) return;
			await sign.finish({ address }, ctx);
			setUrl(undefined);
		});
	return (
		<Stack align="stretch" gap="small">
			<Text>{t(signedIn ? "signedIn" : "signedOut")}</Text>
			{url === undefined ? (
				<Button disabled={sign === undefined} hierarchy="secondary" onClick={start} pending={action.pending}>
					{t(signedIn ? "signInAgain" : "signIn")}
				</Button>
			) : (
				<>
					<ButtonLink hierarchy="secondary" href={url} rel="noopener noreferrer" target="_blank">
						{t("openSlack")}
					</ButtonLink>
					<Text>{t("pasteHelp")}</Text>
					<Field.Root name="address">
						<Field.Label>{t("address")}</Field.Label>
						<Input
							autoComplete="off"
							onChange={(event) => setAddress(event.currentTarget.value)}
							placeholder="http://localhost:19876/callback?code=…"
							value={address}
						/>
					</Field.Root>
					<Button disabled={address.trim() === ""} onClick={finish} pending={action.pending}>
						{t("finish")}
					</Button>
				</>
			)}
			{signedIn && url === undefined ? (
				<Button
					disabled={sign === undefined}
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => sign?.signOut({}, ctx))}
				>
					{t("signOut")}
				</Button>
			) : null}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
