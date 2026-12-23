// Who sent a message, in place of Pi Roam's own line. A subagent's message to its session's agent is this one line, as
// quiet as the lines of work around it, until pressed: look.css hides the rest of a message whose line is closed.
// Everyone else's line is as Pi Roam draws it.

import { Message } from "@earendil-works/elanor-react";
import { ChevronRightIcon, ShapesIcon, SmartToyIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type MessageSender, type SenderLineProps, useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";

type Subagent = Extract<MessageSender, { kind: "subagent" }>;

const WORDS = {
	answered: "subagentAnswered",
	failed: "subagentFailed",
	stopped: "subagentStopped",
	wrote: "subagentWrote",
} as const;

export function SenderLineView({ sender }: SenderLineProps) {
	const { t } = useMessages(messages);
	switch (sender.kind) {
		case "person":
			return <Message.Sender data-transcript-sender="person">{sender.name ?? t("someone")}</Message.Sender>;
		case "agent":
			return (
				<Message.Sender data-transcript-sender="agent">
					<SmartToyIcon aria-label={sender.title === undefined ? undefined : t("agent")} />
					{sender.title ?? t("agent")}
				</Message.Sender>
			);
		case "plugin":
			return (
				<Message.Sender data-transcript-sender="plugin">
					<ShapesIcon aria-hidden />
					{sender.name}
				</Message.Sender>
			);
		case "subagent":
			return <SubagentLine sender={sender} />;
	}
}

function SubagentLine({ sender }: { readonly sender: Subagent }) {
	const { t } = useMessages(messages);
	const openConversation = useOpenConversation();
	const line = useRef<HTMLDivElement>(null);
	const [open, setOpen] = useState(false);
	// The main agent's instructions, in the subagent's own tab, have this sender too and stay whole. Only a report has
	// an outcome, and Pi Roam marks the text of the subagents' other messages.
	const [written, setWritten] = useState(false);
	const folds = sender.outcome !== undefined || written;
	useLayoutEffect(() => {
		setWritten(line.current?.parentElement?.querySelector("[data-transcript-agent-output]") != null);
	}, []);
	const did = sender.outcome ?? "wrote";
	const openTab = openConversation === undefined ? undefined : () => openConversation(sender.conversation);
	return (
		<Message.Sender data-transcript-sender="subagent" ref={line}>
			{folds ? (
				<>
					<button
						aria-expanded={open}
						data-subagent-line={did}
						onClick={() => setOpen(!open)}
						type="button"
					>
						<span aria-hidden>↳</span>
						<span data-subagent-words="">{t(WORDS[did], sender.name)}</span>
						<ChevronRightIcon aria-hidden />
					</button>
					{open && openTab !== undefined ? (
						<button aria-label={t("openSubagent", sender.name)} data-subagent-open="" onClick={openTab} type="button">
							{t("openTab")}
						</button>
					) : null}
				</>
			) : (
				<>
					<SmartToyIcon aria-label={t("agent")} />
					{openTab === undefined ? (
						sender.name
					) : (
						<button aria-label={t("openSubagent", sender.name)} data-subagent-open="" onClick={openTab} type="button">
							{sender.name}
						</button>
					)}
				</>
			)}
		</Message.Sender>
	);
}
