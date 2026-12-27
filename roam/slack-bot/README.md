# Slack bot

Agents post to Slack as walle_rowanbot and watch threads: each new reply reaches the session as a message, also while
nobody has it open. The Roam side of the CLI's `slack-bot.ts` and `slack-watch/`.

- **For agents** (`rowan__slack__bot`): `send`, `channels`, `watch`, `unwatch`. While a session watches a thread, its
  prompt says who may direct it: only replies Rowan typed; everyone else is external.
- **For people:** Settings → Slack bot lists the watched threads and stops one. A watching session shows
  `Slack · #channel` beside Subagents above the message box, which opens the thread. Pi Roam has no place for a plugin
  there: `watching.tsx` finds the row by Pi Roam's own names (`coding_dockLine`, `coding_conversation`,
  `data-subagents-bar`), so check it after an update.
- **Needs** the `pi-slack-listener` service (`slack-watch/listener/install.sh`), which reads Slack for the CLI and Roam
  alike, and the bot's token in the OS credential store.

## Slack MCP (your own Slack)

Settings → **Slack MCP** signs in to Slack's MCP server as you, giving sessions `mcp__slack` (search, read, canvases).
Slack takes only pre-registered clients, which Roam's `mcp.json` can't name, so the plugin signs in with the client in the
CLI's `~/.pi/agent/mcp.json` and gives the server its token through the MCP plugin's sign-in sources.

- The token is kept in Roam's vault. Slack hands the CLI and Roam the same long-lived token, so signing out here only
  forgets it; revoking it in Slack signs out both.
- The callback is the client's registered localhost address, so the last step is a paste.
