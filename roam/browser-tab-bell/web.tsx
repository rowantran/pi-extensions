import { defineFacet } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { TabTitle } from "./tab-title.tsx";

export default defineFacet((_host, self) => {
	pageHold(self, TabTitle);
});
