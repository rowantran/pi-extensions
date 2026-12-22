/** Ghostty's `adjust-cell-height = 10%`: each line is a tenth taller than the font's own. */
const CELL = 1.1;

/**
 * Sets `--terminal-line-height` from the font the page really draws with. CSS can't say "the font's own line height
 * plus 10%", and the font is the device's, so its metrics are only known here.
 */
export async function matchLineHeight(): Promise<void> {
	await document.fonts.ready;
	const probe = document.createElement("div");
	probe.textContent = "Mg";
	probe.style.cssText =
		"position:absolute;visibility:hidden;font-family:var(--terminal-font);font-size:100px;line-height:normal";
	document.body.append(probe);
	const own = probe.getBoundingClientRect().height / 100;
	probe.remove();
	if (own > 0) document.documentElement.style.setProperty("--terminal-line-height", (own * CELL).toFixed(3));
}
