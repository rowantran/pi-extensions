// On a session's worker: its automatic title (session-naming-worker.ts).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSessionNaming } from "./session-naming-worker.ts";

export default defineFacet((host) => {
	serveSessionNaming(host);
});
