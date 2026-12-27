# Auto session rename

Automatic session titles, as the CLI's `auto-session-name.ts` makes them: after the first run, at your turns 4, 8, 16 and so on, and after the run that follows a compaction. Both read `~/.pi/agent/auto-session-name.json` (the model, or `"enabled": false`) and share `session-name/title.ts`. A name you or an agent chose is never replaced. A session that still has Pi Roam's name, its first message, gets a title at the end of its next run. Failures are in the server's log, as `rowan.auto-session-rename: naming a session`.
