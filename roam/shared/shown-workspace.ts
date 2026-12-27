import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";

/** The workspace the page shows: a session, a project or Global; none at Home. */
export function useShownWorkspace(): WorkspaceId | undefined {
	const route = useRoute();
	return route.kind === "target" || route.kind === "at" ? route.target.workspace : undefined;
}
