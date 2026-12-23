// Links to other sites open in Firefox from Chrome's installed Pi Roam app on a Mac (firefox-link.ts): a click, a
// middle click or a Cmd+click on such a link, and a `window.open` of one. Elsewhere this does nothing.

import { useEffect } from "react";
import { firefoxLink, sendsLinksToFirefox } from "./firefox-link.ts";

function linkOf(event: MouseEvent): HTMLAnchorElement | undefined {
	for (const target of event.composedPath()) {
		if (target instanceof HTMLAnchorElement && target.href !== "") return target;
	}
	return undefined;
}

function openInFirefox(link: string) {
	// Chrome hands an external scheme's address to its app and leaves the page where it is.
	window.location.href = link;
}

export function FirefoxLinks() {
	useEffect(() => {
		const browser = {
			userAgent: navigator.userAgent,
			standalone: window.matchMedia("(display-mode: standalone)").matches,
		};
		if (!sendsLinksToFirefox(browser)) return;
		const follow = (event: MouseEvent) => {
			if (event.defaultPrevented || (event.type === "click" ? event.button !== 0 : event.button !== 1)) return;
			const anchor = linkOf(event);
			const link = anchor && firefoxLink(anchor.href, window.location.origin);
			if (link === undefined) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			openInFirefox(link);
		};
		const open = window.open;
		window.open = function (url?: string | URL, target?: string, features?: string) {
			const link = url === undefined ? undefined : firefoxLink(String(url), window.location.origin);
			if (link === undefined) return open.call(window, url, target, features);
			openInFirefox(link);
			return null;
		};
		// Capture, so a link's own handler (React's, at the root) never opens it in Chrome too.
		window.addEventListener("click", follow, true);
		window.addEventListener("auxclick", follow, true);
		return () => {
			window.removeEventListener("click", follow, true);
			window.removeEventListener("auxclick", follow, true);
			window.open = open;
		};
	}, []);
	return null;
}
