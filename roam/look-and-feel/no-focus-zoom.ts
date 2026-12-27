// An iPhone zooms the page in when a field with text under 16px gets the focus, and the message box has 14px (look.css).
// A largest scale of 1 stops that. A pinch still zooms there: iOS ignores the limit for one. Other systems obey it, so
// only iOS gets it.

import { useEffect } from "react";

export function NoFocusZoom() {
	useEffect(() => {
		const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
		if (viewport === null || !CSS.supports("-webkit-touch-callout", "none")) return;
		const before = viewport.content;
		viewport.content = `${before}, maximum-scale=1`;
		return () => {
			viewport.content = before;
		};
	}, []);
	return null;
}
