// The composer's footer as the CLI's (its codex-footer.ts), without the session's name, which the sidebar shows:
//
//   claude-opus-5-5 high (400k ctx) · 74% left · ⚡ fast ·  rowan-v2-dev · ~/workplace/isara (main)
//   $18.198
//
// The model, thinking, context, folder and cost stay Pi Roam's own controls, so each still opens what it opened. Where
// the CLI words one otherwise, look.css draws those words in its place, from the `--footer-*` variables set here.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { plugin, useHeld, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type CSSProperties, cloneElement, isValidElement, type ReactElement, type RefObject, useEffect, useRef, useState } from "react";
import { contextLeft, windowText } from "./context-left.ts";
import { FolderFacts, SessionCost } from "./contract.ts";
import { dollars } from "./cost.ts";

/** The Isara plugin's `⚡ fast` (its `contract.web.ts`), by name: nothing while requests don't use fast mode. */
const FastModeMark = plugin("isara.models").component<{ readonly where: MentionWhere }>("fast-mode-mark");

/** What the page's `SessionLocation` element takes (`location`): `line` draws the folder's path, `icon` a computer. */
type Where = { readonly session: SessionId; readonly conversation: ConversationKey; readonly look?: "line" | "icon" };

export function Footer(props: ComposerFooterViewProps) {
	const { pickers, location, figures, BuiltIn } = props;
	// Another Pi Roam version may hand over another element: then the row stays the built-in one.
	if (!isValidElement<Where>(location) || location.props.session === undefined || location.props.conversation === undefined)
		return <BuiltIn BuiltIn={BuiltIn} figures={figures} location={location} pickers={pickers} />;
	return <Lines {...props} location={location} />;
}

function Lines({
	pickers,
	location,
	figures,
}: Omit<ComposerFooterViewProps, "location"> & { readonly location: ReactElement<Where> }) {
	const { session, conversation } = location.props;
	const row = useRef<HTMLDivElement>(null);
	const share = useContextShare(row);

	const choice = useHeld(ConversationChoice, { session, conversation }, ["model"]);
	const chosen = choice.kind === "ready" ? choice.held.data.model : null;
	const models = useSessionModels(session, "own");
	const size =
		models.kind === "ready"
			? models.rows
					.find(({ provider }) => provider === chosen?.provider)
					?.models.find(({ model }) => model === chosen?.model)?.contextWindow
			: undefined;
	const left = contextLeft(share === undefined || size === undefined ? undefined : share * size, size);

	const at = useConversationLocation(session, conversation);
	const where = at.kind === "ready" ? at.chosen : null;
	const machines = useMachines(session);
	const devices = useThings(session, { kind: ThisDevice });
	const here = devices.kind === "ready" && where !== null && devices.rows[0]?.thing === String(where.machine);
	// Only this machine's files are the server's to read.
	const facts = useHeld(FolderFacts, here ? { folder: where.folder } : undefined, ["branch", "host"]);
	const { branch, host } = facts.kind === "ready" ? facts.held.data : { branch: "", host: undefined };
	const machine =
		here || machines.kind !== "ready" ? host : machines.rows.find((row) => row.machine === where?.machine)?.name;

	const spending = useHeld(SessionCost, { session, conversation }, ["cost"]);
	const cost = spending.kind === "ready" ? spending.held.data.cost : undefined;

	// JSON's quoting is CSS's, for a model's id and these words.
	const words = {
		"--footer-model": chosen === null ? undefined : JSON.stringify(chosen.model),
		"--footer-context": JSON.stringify(left.text),
		"--footer-cost": cost === undefined ? undefined : JSON.stringify(dollars(cost.own + cost.subagents)),
	} as CSSProperties;
	return (
		<div data-context-level={left.level} data-cost-known={cost === undefined ? undefined : ""} data-model-known={chosen === null ? undefined : ""} data-terminal-footer="" ref={row} style={words}>
			<span data-segment="model">
				{pickers}
				{size === undefined ? null : <span>({windowText(size)} ctx)</span>}
			</span>
			{figures}
			<span data-segment="fast">
				<FastModeMark where={{ workspace: session, session, conversation }} />
			</span>
			{machine === undefined ? null : (
				<span data-segment="machine">
					<span aria-hidden data-machine-badge="">
						{"\uEB3A "}
					</span>
					{machine}
				</span>
			)}
			<span data-segment="where">
				{cloneElement(location, { look: "line" })}
				{branch === "" ? null : <span data-terminal-branch="">({branch})</span>}
			</span>
			<span aria-hidden data-line-break="" />
			{cost === undefined || cost.count === 0 ? null : (
				<span data-cost-parts="">
					{` = main ${dollars(cost.own)} + ${cost.count === 1 ? "1 subagent" : `${cost.count} subagents`} ${dollars(cost.subagents)}`}
				</span>
			)}
		</div>
	);
}

/**
 * The share of the context window in use (0 to 1), read off Pi Roam's own meter in `row`: a plugin isn't given the
 * number. None while the figure beside the meter says it isn't known.
 */
function useContextShare(row: RefObject<HTMLElement | null>): number | undefined {
	const [share, setShare] = useState<number>();
	useEffect(() => {
		const element = row.current;
		if (element === null) return;
		const read = () => {
			const figure = element.querySelector('[data-figure="context"]');
			const now = figure?.querySelector('[role="meter"]')?.getAttribute("aria-valuenow");
			const known = /^\d/.test(figure?.querySelector("[data-figure-value]")?.textContent ?? "");
			setShare(known && now != null ? Number(now) / 100 : undefined);
		};
		read();
		const observer = new MutationObserver(read);
		observer.observe(element, { subtree: true, childList: true, characterData: true, attributeFilter: ["aria-valuenow"] });
		return () => observer.disconnect();
	}, [row]);
	return share;
}
