import { obj, Server, str } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { personalPlugin } from "./plugin.ts";

/** Every session on this Pi, the newest activity first: what the page watches to say one finished. */
export const RecentSessions = personalPlugin.selection("recent-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** A folder on the machine this Pi runs on, for the footer: its Git branch ("": none), live, and the machine's host name. */
export const FolderFacts = personalPlugin.remote("folder-facts", {
	version: 1,
	params: { folder: str({ max: 4_096 }) },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { branch: str(), host: str() },
});
