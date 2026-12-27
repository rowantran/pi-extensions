// A desktop notification when a session finishes while its page is in the background: the browser's form of the CLI's
// terminal bell. It needs the page (or the installed app) open, and one press of "Turn on notifications".

import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useCommand, useLinks, useMessages, useSelection } from "@earendil-works/pi-roam/v1/web";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useRef } from "react";
import { RecentSessions } from "./contract.ts";
import { finished, type Status } from "../shared/finished.ts";
import { messages } from "./messages.ts";
import { desktopNotificationsPlugin } from "./plugin.ts";

export const TurnOn = {
	id: desktopNotificationsPlugin.id("turn-on-notifications"),
	title: messages.message("turnOn"),
};

export function Notifications() {
	const sessions = useSelection(RecentSessions, { workspace: PI_WORKSPACE, screen: "rowan.page" });
	const links = useLinks();
	const { t } = useMessages(messages);
	const before = useRef<ReadonlyMap<string, Status>>(new Map());
	useCommand(TurnOn, () => void globalThis.Notification?.requestPermission());
	const rows = sessions.kind === "ready" ? sessions.rows : undefined;
	useEffect(() => {
		if (rows === undefined) return;
		const now = new Map(rows.map((row) => [row.row as string, markOf(row)]));
		const done = new Set(finished(before.current, now));
		before.current = now;
		if (!document.hidden && document.hasFocus()) return;
		if (globalThis.Notification?.permission !== "granted") return;
		for (const row of rows.filter(({ row }) => done.has(row))) {
			const body = t(markOf(row) === "failed" ? "failed" : "finished");
			const notification = new Notification(row.name, { body, tag: row.row });
			notification.onclick = () => {
				window.focus();
				links.open({ kind: "workspace", workspace: row.row });
				notification.close();
			};
		}
	}, [rows, links, t]);
	return null;
}
