import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { desktopNotificationsPlugin } from "./plugin.ts";

/** Every session on this Pi, the newest activity first: what the page watches to say one finished. */
export const RecentSessions = desktopNotificationsPlugin.selection("recent-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});
