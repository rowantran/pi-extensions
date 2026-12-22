# Slack bot

Agents post to Slack as walle_rowanbot and watch threads: each new reply reaches the session as a message, also while
nobody has it open. The Roam side of the CLI's `slack-bot.ts` and `slack-watch/`.

- **For agents** (`rowan__slack__bot`): `send`, `channels`, `watch`, `unwatch`. While a session watches a thread, its
  prompt says who may direct it: only replies Rowan typed; everyone else is external.
- **For people:** Settings → Slack bot lists the watched threads and stops one. A watching session's composer shows
  `Slack: #channel`, which opens the thread.
- **Needs** the `pi-slack-listener` service (`slack-watch/listener/install.sh`), which reads Slack for the CLI and Roam
  alike, and the bot's token in the OS credential store.
