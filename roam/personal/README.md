# Rowan's preferences

- **400k context window** on Claude, GPT and Gemini Neon models of the Isara provider (`context-window.ts`), through
  that plugin's `ModelAdjustments`.
- **Terminal look:** the CLI's colors and Ghostty's text, in light and dark.
  - `theme.css` has every color. `theme.py` writes it from the CLI's themes in `~/.pi/agent/themes`; run it after
    changing one.
  - `look.css` has the sizes and says which part gets which color. Text is 14px on lines of 18.5px, measured
    on a Ghostty screenshot, on a phone too; on a computer each character is 8px wide. A phone, or a window under
    768px, has a 12px footer. `no-focus-zoom.ts` stops an iPhone from zooming in on text that small. The conversation is up to 960px wide. Some selectors match parts of Pi
    Roam's own class names (`rows_verb`, `rows_bubble`, `column_column`, `message-module_toggle`), so check them after an
    update: a miss only loses that styling.
  - `footer.tsx` is the CLI's footer under the composer: model, thinking, context window, context left, Isara's `⚡ fast`
    while requests use fast mode, host, folder and Git branch, then the cost with the subagents' (`worker.ts` reads
    it), split into main and subagents while pointed at. Each still opens Pi Roam's own menu or details.
  - `session-title.tsx` shows the session's name in the top bar, bold in the accent color, whether the sidebar shows or
    not. The browser's tab reads "<session> -- Pi Roam".
  - A collapsed sidebar takes no room, as on a phone. A button at the top left shows it again (`show-sidebar.tsx`), and
    so do the keys of Pi Roam's Show sidebar command.
  - A subagent's message to its session's agent is one line, such as "↳ reviewer reported", until pressed
    (`sender-line.tsx`). A failed or stopped one is colored. It still ends the block of work before it: Pi Roam has no
    way for a plugin to put it inside. The file also redraws Pi Roam's other sender lines, so compare it with
    `plugins/transcript/message-sender.tsx` after an update.
  - Starting a subagent is a step in the block of work around it, not a box of its own (`spawn-card.ts`). When a script
    starts it, the block says "Ran a script"; press it to see the start among the script's calls. The bar above the
    message box lists the subagents and opens their tabs. This works because Pi Roam keeps the first card of a tool by
    plugin folder, and `roam/personal` comes before its `subagents`, so check it after an update.
  - With the system's reduced motion on, a message shows as it arrives. Pi Roam's own keeps it unseen until all of it is
    there. This overrides Elanor's `elanor-reveal-hidden` highlight and `data-reveal` marks, so check it after an update.
  - Letters are as thick as Ghostty's with `font-thicken-strength = 64`, by a stroke in `look.css`.
  - Berkeley Mono comes from the device's installed fonts; a device without it uses its own monospace font.
- **Automatic session titles** (`session-naming-worker.ts`), as the CLI's `auto-session-name.ts` makes them: after the
  first run, at your turns 4, 8, 16 and so on, and after the run that follows a compaction. Both read
  `~/.pi/agent/auto-session-name.json` (the model, or `"enabled": false`) and share `session-name/title.ts`.
  - A name you or an agent chose is never replaced. A session that still has Pi Roam's name, its first message, gets a
    title at the end of its next run.
  - Failures are in the server's log, as `rowan.personal: naming a session`.
- **Notifications** when a session finishes while the app is in the background. Run "Turn on notifications" from the
  command menu once per browser. The app must be open.
- **The tab's bell** (`bell.ts`): the tab's title starts with "🔔 " while the session it shows asks you something (a
  request of yours in the Inbox's Waiting for me that was asked there), or after a run there ended while the window
  had no focus, until the window gets the focus. It is the CLI's terminal bell for whatever reads window titles: on
  Rowan's Mac, the AeroSpace workspace bar (`~/.config/aerospace-workspaces`, "Web app windows").
- **Links in Firefox** (`firefox-link.ts`, `firefox-links.tsx`): in the app Chrome installs on a Mac, a link to another
  site (a click, a middle click, Cmd+click, `window.open`) opens in Firefox. The page opens it as
  `rowan-firefox:<address>`, which FirefoxLinks.app (`~/.config/firefox-links` in Rowan's dotfiles) hands to Firefox.
  Chrome asks once before it opens that app: tick "Always allow". A Chrome tab, other browsers and phones keep their
  links.
- **Previous session** and **Next session** commands (`session-keys.tsx`), in the sidebar's order. They have no default
  keys: set them in `~/.config/pi/server/default/keybindings.json`. The order is read from the sidebar's rows
  (`data-coding-row`), so check it after an update.
  - Firefox keeps its own tab keys on a Mac: Cmd+Shift+[ and ], Cmd+Option with an arrow, Ctrl+Tab.
  - The message box takes Cmd+B, Cmd+I and Cmd+U.
- **A field for a sign-in link** on the signed-out page (`paste-sign-in.ts`), for an iPhone's home screen app: it shares
  no sign-in with Safari, and iOS opens links in Safari. Paste the link from `pi-roam`, or from Your settings → Sign-ins
  and security → Sign in another device.
