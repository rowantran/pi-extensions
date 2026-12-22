# Rowan's preferences

- **400k context window** on Claude, GPT and Gemini Neon models of the Isara provider (`context-window.ts`), through
  that plugin's `ModelAdjustments`.
- **Terminal look:** the CLI's colors and Ghostty's text, in light and dark.
  - `theme.css` has every color. `theme.py` writes it from the CLI's themes in `~/.pi/agent/themes`; run it after
    changing one.
  - `look.css` has the sizes and says which part gets which color. Text is 12px on a computer; a phone keeps Pi Roam's
    sizes. Some selectors match parts of Pi Roam's own class names (`rows_verb`, `rows_bubble`), so check them after an
    update: a miss only loses that color.
  - `line-height.ts` makes lines 10% taller than the font's own, as Ghostty's `adjust-cell-height` does.
  - `footer.tsx` is the row under the composer: model, context, cost, folder and Git branch.
  - Berkeley Mono comes from the device's installed fonts; a device without it uses its own monospace font.
- **Notifications** when a session finishes while the app is in the background. Run "Turn on notifications" from the
  command menu once per browser. The app must be open.
