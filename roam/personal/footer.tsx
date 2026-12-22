// The composer's footer as the CLI's: model and thinking, context, then the folder and its branch, dots between.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { cloneElement, isValidElement, type ReactElement } from "react";
import { FolderBranch } from "./contract.ts";

/** What the page's `SessionLocation` element takes (`location`): `line` draws the folder's path, `icon` a computer. */
type Where = { readonly session: SessionId; readonly conversation?: ConversationKey; readonly look?: "line" | "icon" };

export function Footer({ pickers, location, figures, BuiltIn }: ComposerFooterViewProps) {
	// Another Pi Roam version may hand over another element: then the row stays the built-in one.
	if (!isValidElement<Where>(location) || location.props.session === undefined)
		return <BuiltIn BuiltIn={BuiltIn} figures={figures} location={location} pickers={pickers} />;
	return (
		<div data-terminal-footer="">
			{pickers}
			<span data-separator="">·</span>
			{figures}
			<span data-separator="where">·</span>
			<Folder location={location} />
		</div>
	);
}

function Folder({ location }: { readonly location: ReactElement<Where> }) {
	const { session, conversation } = location.props;
	const where = useConversationLocation(session, conversation);
	const folder = where.kind === "ready" ? where.chosen?.folder : undefined;
	const hold = useHeld(FolderBranch, folder === undefined ? undefined : { folder }, ["branch"]);
	const branch = hold.kind === "ready" ? hold.held.data.branch : "";
	return (
		<span data-terminal-where="">
			{cloneElement(location, { look: "line" })}
			{branch === "" ? null : <span data-terminal-branch="">({branch})</span>}
		</span>
	);
}
