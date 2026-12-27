import { defineFacet } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts } from "@earendil-works/pi-roam/v1/server";
import { PASTE_SIGN_IN } from "./paste-sign-in.ts";

export default defineFacet((_host, self) => {
	self.contribute(PageHeadScripts, { source: PASTE_SIGN_IN, when: "signedOut" });
});
