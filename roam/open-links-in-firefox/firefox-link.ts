// Links in Firefox: in the Pi Roam app Chrome installs on a Mac, a link to another site opens in Firefox, not in a
// Chrome window. The page can't start Firefox itself, so it opens the link's address under the URL scheme of a small
// Mac app that hands it to Firefox (FirefoxLinks.app, in Rowan's dotfiles: ~/.config/firefox-links). Chrome asks once
// before it opens that app; tick "Always allow".

/** The Mac app's URL scheme. */
export const SCHEME = "rowan-firefox";

/**
 * The address that opens `href` in Firefox: `rowan-firefox:` and the link's whole address, encoded. Undefined for an
 * address Pi Roam keeps: one of its own pages (same origin), anything but http and https, or one that doesn't parse.
 */
export function firefoxLink(href: string, origin: string): string | undefined {
	let url: URL;
	try {
		url = new URL(href, origin);
	} catch {
		return undefined;
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
	if (url.origin === origin) return undefined;
	return `${SCHEME}:${encodeURIComponent(url.href)}`;
}

/** The parts of a page and browser that say whether this is Chrome's installed app on a Mac. */
export type Browser = { readonly userAgent: string; readonly standalone: boolean };

/**
 * Whether links should go to Firefox: in an installed app window (display mode standalone) of Chrome on a Mac. A
 * Chrome tab, Firefox, Safari, a phone and Pi Roam's own Mac app keep their links.
 */
export function sendsLinksToFirefox({ userAgent, standalone }: Browser): boolean {
	return standalone && userAgent.includes("Macintosh") && userAgent.includes("Chrome/");
}
