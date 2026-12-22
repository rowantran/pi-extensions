import { obj, Server, str } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { personalPlugin } from "./plugin.ts";

/** Every session on this Pi, the newest activity first: what the page watches to say one finished. */
export const RecentSessions = personalPlugin.selection("recent-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The Git branch of a folder on this Pi's machine ("": none), followed while someone looks. The owner's only. */
export const FolderBranch = personalPlugin.remote("branch", {
	version: 1,
	params: { folder: str({ max: 4_096 }) },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { branch: str() },
});
