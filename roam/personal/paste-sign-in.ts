/**
 * A field for a sign-in link on the signed-out page. An iPhone's home screen app shares no sign-in with Safari, and
 * iOS opens a link in Safari, never in the app: pasting is the only way in. It takes Pi Roam's own one-time links,
 * whatever host they name, and opens them on this one, so it signs nobody in by itself.
 *
 * It runs in the page's head with no plugin beside it (`PageHeadScripts`), so it is plain script. The page's CSP allows
 * no inline style; styles set by script are allowed.
 */
export const PASTE_SIGN_IN = String.raw`(() => {
	const linkIn = (text) => text.match(/\/_pi-roam\/sign-in\/(?:owner|link)\/#[\w.~-]+/)?.[0];
	const add = () => {
		const form = document.createElement("form");
		const field = document.createElement("input");
		const button = document.createElement("button");
		const note = document.createElement("p");
		field.type = "text";
		field.placeholder = "Paste a sign-in link";
		field.setAttribute("aria-label", "Sign-in link");
		field.autocomplete = "off";
		field.autocapitalize = "none";
		field.spellcheck = false;
		button.textContent = "Sign in";
		note.setAttribute("role", "status");
		const control = "box-sizing: border-box; min-block-size: 48px; padding-inline: 12px; font: inherit; border: 1px solid var(--semantic-color-border-edge); color: var(--semantic-color-text-primary); background: var(--semantic-color-background-fill-secondary);";
		// 16px: iOS zooms into a field with smaller text.
		form.style.cssText = "position: fixed; inset-inline: 0; inset-block-start: 40%; inline-size: min(28rem, 100% - 32px); margin-inline: auto; display: flex; flex-wrap: wrap; gap: 8px; font: 16px var(--semantic-font-family-ui);";
		field.style.cssText = control + "flex: 1; min-inline-size: 0;";
		button.style.cssText = control + "cursor: pointer;";
		note.style.cssText = "flex-basis: 100%; margin: 0; min-block-size: 1.5em; color: var(--semantic-color-text-secondary);";
		form.append(field, button, note);
		const open = () => {
			const link = linkIn(field.value);
			if (link !== undefined) location.assign(link);
			return link !== undefined;
		};
		field.addEventListener("input", (event) => {
			if (event.inputType === "insertFromPaste") open();
		});
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			if (!open()) note.textContent = "That isn't a Pi Roam sign-in link.";
		});
		document.body.append(form);
	};
	if (document.body === null) addEventListener("DOMContentLoaded", add, { once: true });
	else add();
})();`;
