import assert from "node:assert/strict";
import { test } from "node:test";
import { firefoxLink, SCHEME, sendsLinksToFirefox } from "../roam/open-links-in-firefox/firefox-link.ts";

const ORIGIN = "https://devbox.example.ts.net:8799";

test("a link to another site opens under the Firefox app's scheme, its address whole", () => {
	const href = "https://github.com/o/r/pull/1?x=1&y=a b#c";
	const link = firefoxLink(href, ORIGIN);
	assert.ok(link.startsWith(`${SCHEME}:`));
	assert.equal(decodeURIComponent(link.slice(SCHEME.length + 1)), new URL(href).href);
	assert.equal(firefoxLink("http://example.com", ORIGIN), `${SCHEME}:${encodeURIComponent("http://example.com/")}`);
});

test("Pi Roam's own pages, other schemes and bad addresses stay", () => {
	assert.equal(firefoxLink(`${ORIGIN}/w/a/b?app=pi.coding.app`, ORIGIN), undefined);
	assert.equal(firefoxLink("/w/a/b", ORIGIN), undefined);
	assert.equal(firefoxLink("mailto:a@example.com", ORIGIN), undefined);
	assert.equal(firefoxLink("javascript:void 0", ORIGIN), undefined);
	assert.equal(firefoxLink("blob:https://devbox.example.ts.net:8799/x", ORIGIN), undefined);
	assert.equal(firefoxLink("http://[bad", ORIGIN), undefined);
	// Another port is another site.
	assert.ok(firefoxLink("https://devbox.example.ts.net:8800/", ORIGIN));
});

const MAC_CHROME =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
const MAC_FIREFOX = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:147.0) Gecko/20100101 Firefox/147.0";
const MAC_SAFARI =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15";
// iPhone: a home screen app is Safari's (WebKit) whichever browser added it; Chrome on iOS says CriOS, not Chrome.
const IPHONE_SAFARI =
	"Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME =
	"Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/158.0.0.0 Mobile/15E148 Safari/604.1";
// An iPad asks for desktop sites, so it says Macintosh, but never Chrome/.
const IPAD_SAFARI = MAC_SAFARI;
const ANDROID_CHROME =
	"Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";

test("only Chrome's installed app on a Mac sends links to Firefox", () => {
	assert.equal(sendsLinksToFirefox({ userAgent: MAC_CHROME, standalone: true }), true);
	assert.equal(sendsLinksToFirefox({ userAgent: MAC_CHROME, standalone: false }), false);
	assert.equal(sendsLinksToFirefox({ userAgent: MAC_FIREFOX, standalone: true }), false);
	assert.equal(sendsLinksToFirefox({ userAgent: MAC_SAFARI, standalone: true }), false);
	assert.equal(sendsLinksToFirefox({ userAgent: ANDROID_CHROME, standalone: true }), false);
	for (const userAgent of [IPHONE_SAFARI, IPHONE_CHROME, IPAD_SAFARI]) {
		assert.equal(sendsLinksToFirefox({ userAgent, standalone: true }), false, userAgent);
		assert.equal(sendsLinksToFirefox({ userAgent, standalone: false }), false, userAgent);
	}
});
