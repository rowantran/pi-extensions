# Pi extensions

Personal extensions packaged for the Pi coding agent.

## Install

```bash
pi install git:github.com/rowantran/pi-extensions
```

Update the installed package with:

```bash
pi update --extensions
```

Pi manages the checkout under `~/.pi/agent/git/`. Keep development checkouts
outside `~/.pi/agent/extensions` to prevent duplicate extension loading.

The machine-local Isara provider is intentionally excluded from this repository.

## Context windows

`context-window.ts` sets a 400,000-token window for every chat model across
providers, whatever its family or GPT-OSS. It caps every window above 400,000
and raises GPT's 272,000-token default (matched by model ID and Isara route
name). Smaller windows are real limits and stay as they are.

The policy runs at session start, on model selection, and on input after
catalog refreshes. `pi --list-models` shows the original provider defaults
because it does not start a session. With Pi's default 16,384-token reserve,
automatic compaction starts above 383,616 tokens. This extension does not
configure server-side compaction.

The Pi Roam plugin (`roam/custom-context-window`) applies the same rule to Isara
models via that plugin's `ModelAdjustments` and to every configurable model
provider (pi-ai's built-in providers such as OpenRouter, Anthropic, OpenAI and
Google, and compatible endpoints) through each model's context window override;
see [`roam/custom-context-window/README.md`](roam/custom-context-window/README.md).

## Compact codemode

`codemode-compact.ts` registers Pi's `codemode` tool with the same compact tree
as the other tools. Each nested tool call is one row, drawn like a direct call
(`Read(...)`, `Bash(...)`), followed by the script's outcome. Clicking the call
adds the error details and the full output; alt+o adds the original script. The heading
uses the script's first `// comment` line, and a prompt guideline asks the model
to write one.

Pi skips its replaceable built-in `codemode` extension when this one registers
the tool, and it prints a warning at startup. To remove the warning, disable the
built-in in `~/.pi/agent/settings.json`:

```json
{ "extensions": ["-builtin:codemode"] }
```

## Grouped activity

`grouped-activity.ts` groups thinking, tool calls, background shell check-ins,
and shell and agent returns into work blocks. User messages, assistant replies
and unrelated transcript entries end a block. If Pi goes idle and a background
result starts it again, the work stays together unless a message intervened.

- Replies keep the message background (from `assistant-background.ts`),
  including their own thinking. Work blocks use the default background.
- Ctrl+T, Pi's thinking toggle, collapses or expands every work block:

  ```text
  ▸ ╌╌ 2 earlier tool calls · 1 thinking block ╌╌╌╌╌╌╌╌
    ↳ Shell(Build project) · 57s
    ↳ Agent(Review changes) · 32s
    • Read(build/report.json)
   Worked for 20s
  ```

  Collapsed (the default), a block shows its last three activities, one line
  each. The header counts hidden items by type and flags failed or timed-out
  background tasks. If there's no thinking and at most three activities there's
  no header. Expanded, the header shows totals and the block shows thinking,
  calls and notices with short results in their original order.
- Click a header or expanded thinking to toggle just that block. Replies
  have their own thinking toggle. Ctrl+O or a click on a visible call or
  notice shows its full output.
- `worked-for.ts` records the time from when Pi starts working until it
  settles. A spinner and `Working for 12s` appear on the last work block
  instead of next to the editor. If there's no work block, the time appears
  on its own above the reply. Expanded blocks show each `Worked for` marker
  separately. Collapsed blocks add those times and any current active time,
  excluding idle gaps. For example, 12s of work, a 45s wait, and 8s of work
  show as `Worked for 20s`. The duration on a ↳ line is the background task's
  own elapsed time; it isn't added to the total.

Clicks need fullscreen mode, which is Pi's default.

## Pseudocode skill and model switcher

For nontrivial work, invoke:

```text
/skill:pseudocode Describe the change you want
```

The skill keeps one conversation through planning, implementation, and review.
It owns the work instructions and works with any selected model. It does not
activate or control the model switcher.

The optional `model-switcher.ts` extension uses Jev to choose a model before
each new user message. Tool follow-ups keep the dispatched model. It adds no
agent tools, commands, work instructions, or handoff messages. Its classifier prompt goes only to the classifier. Pi keeps
the conversation and routing state; there is no separate worker session.

### Agree on a committed skeleton

The agent writes pseudocode and stubs at the real implementation paths. The
skeleton focuses on important contracts, control flow, and assumptions; it need
not compile. The first task commit contains this skeleton, not implementation.
The agent pushes it and opens a draft PR against the appropriate confirmed base
branch. The PR body identifies the skeleton and important decisions and
assumptions, with `Closes #N` only when an issue is assigned.

The agent reports the PR URL and exact skeleton commit SHA, then waits for your
approval of that version before expanding the same files into code. Requested
skeleton revisions become new commits on the same draft PR and need approval of
the revised version. The first skeleton commit stays in history; it is not
amended away. Approval is a behavioral instruction, **not an enforced tool
restriction**. Model selection, classifier output, and successful tool calls
never grant permission to implement.

On an existing branch or resumed task, the agent checks files, history, pushes,
and PRs before repeating actions. It avoids unrelated changes and duplicate PRs.
If existing implementation commits prevent a first skeleton commit, it pauses
to agree a branch approach rather than rewriting history to fabricate one.
Missing GitHub authentication or a usable remote blocks publication; the agent
reports the blocker instead of silently proceeding to implementation.

Implementation and fixes remain commits on the same draft PR, with its summary
and verification results updated. The PR stays a draft during implementation and
review. You own publishing and merging it.

### Configure the model switcher

Create `~/.pi/agent/model-switcher.json` (or use the directory selected by
`PI_CODING_AGENT_DIR`). Use exact provider/model IDs from your installed
providers:

```json
{
  "interactive": "isara/claude-opus-5-5",
  "implementation": "isara/gpt-6-astra",
  "classifier": "typesafe/jev-latest"
}
```

The interactive model handles planning and discussion with you. The
implementation model handles coding, tests, and routine fixes. The IDs above
are examples; each selected provider must have usable credentials. Choose a
registered classifier through a provider you trust. This package does not add
classifier support to the Isara provider or local proxy.

The configuration stays outside the package and is read-only to the extension.
There is no configuration command and no credential belongs in this file.

### Select automatic or manual routing

Use Pi's normal `/model` picker:

- Select `model-switcher/auto` for classifier-based routing.
- Select any physical model for manual control; this bypasses the classifier.
- Select `model-switcher/auto` again to resume automatic routing.

Invoking `/skill:pseudocode` does not change that selection. You can use the
skill without the switcher, and the switcher without the skill.

### How routing works

Jev classifies each new user message as planning, implementation, or review.
Planning and review use the interactive model; implementation uses the other
model. A valid decision needs at least 80% probability to change the phase.
Tool follow-ups keep the dispatched model and thinking level without another
classifier call. File writes do not independently switch models: they can be
planning edits. Tool output can inform classification on the next user message.

Jev receives the current phase, the latest user message, and bounded text from
up to eight recent messages. This **can include private conversation text, code,
and tool output**. System prompts, hidden reasoning, images, and tool arguments
are excluded. Only the classifier input is reduced; the coding model receives
the normal conversation.

An uncertain decision keeps the current phase. An unavailable, disabled
(`"classifier": null`), or failed classifier also keeps the current phase and
warns once per session when a UI is available. Classification has no local
timeout; cancelling the user request also cancels classification.
Without a saved phase, routing starts on the interactive model.
**There is no explicit phase-tool fallback anymore.** If classification cannot
run, choose a model manually through `/model`.

Switching is inferred, not guaranteed at an exact work boundary. Model choice
never approves work or certifies completion. The skill's agreement with the
user still applies regardless of the selected model.

The router returns its phase as Pi's native virtual-model state. Pi preserves
it across resume, branches, and compaction. No extension-specific signal or pin
journal is read or written. Tool follow-ups reuse the previous model; retries
reuse the failed model (or the previous one when no failed response exists).
Direct requests, including compaction, keep the previous physical model and do
not classify. Normal Pi compaction can still occur if a selected model has a
smaller context window.

This uses the same `registerVirtualModel` and `request.state` mechanism as
[Pi's virtual-model example](https://pi.dev/docs/latest/virtual-models), with
ongoing classification rather than a one-time switch after the first edit.

### Upgrade from explicit routing controls

Run `/reload` or start a new Pi session. The `/model-switcher` commands and
`model_switcher_phase` tool have been removed. Old phase signals and manual pins
are ignored; use the native `/model` picker instead. Existing
`model-switcher/auto` sessions retain the phase Pi already saved, then follow
classifier decisions. Very old `workflow/auto` sessions need the new virtual
model selected; their separate legacy phase records are no longer imported.

Existing `workflow.json` settings remain readable when `model-switcher.json`
is absent. If both exist, the new file wins. The extension does not rewrite
either file or change your default model.

## Background agents

Background agents run Pi in RPC mode with a separate, saved conversation. New
agents inherit the parent's model and thinking level and use normal Pi discovery
for providers, extensions, skills, and prompt templates, subject to Pi's usual
settings and project trust rules. No provider-specific path is required.

### Instruction limits

`background_start.task` and `background_send.message` accept at most 16,384
characters. Put larger reports, code, and logs in files, then send their paths
with a short instruction. Oversized instructions are rejected, not truncated.

For OpenAI Responses streams, the extension also cancels the current parent
turn when either tool call's JSON arguments exceed 128 KiB. This includes
`background_start` shell calls. The larger limit allows for JSON escaping and
other fields. The guard counts fragments before Pi parses their growing prefix;
it does not retain their text or affect other tools. Existing background agents
keep running. Other APIs receive the schema and execution limits only.

### Waiting and user questions

A run can end in two ways while background tasks keep running, and completion
notices wake the parent after either one:

- With a normal message, when there is an answer, results, or a question for
  the user. Pi reports the run as done and the bell rings.
- With `background_wait`, when there is nothing for the user to read. The run
  ends without a message, the bell stays quiet, and the program status stays
  `working`.

`background_wait` is therefore not needed in order to wait, and it must not
carry a reply: no model turn follows it, and the user does not see thinking.
The tool description and prompt guidelines state this choice in terms of what
the user has to read, not in terms of whether user input is needed.

`background_wait` returns immediately with `terminate: true`, ending the run
without an automatic model follow-up. It does not poll, collect output, or
block while the task runs.
If no task is running, the tool fails so the model can continue instead of
waiting for a wake-up that will never arrive. Call it alone: Pi ends a tool
batch only when every completed tool in it requests termination. A sibling
that does not terminate still triggers a model follow-up.

Running background tasks alone do not suppress the completion bell.

The tool does not set a waiting flag or write a footer entry. When Pi emits
`agent_settled`, the `emit-terminal-bel.ts` extension stays quiet if the last
tool call was a successful `background_wait`. Under pi-remote, the remote Pi
loads this extension on the host, and pi-remote forwards its bell. The check starts at the later of the logical run's start or
its latest delivered user message. Steering and follow-up input therefore clear
an earlier wait; another successful wait can restore it. Background notices and
assistant reply text do not affect the decision. Sibling call order determines
the last call; tool-result arrival order does not. Success requires a matching
call ID, result tool name, and `isError: false`. Seeing the tool finish during
an active run is not enough: the decision is made only at settlement.

Native Pi reads delivered session history and ignores failed retry and overflow
attempts that Pi marked as omitted. Compaction does not erase the wait decision,
and removing user input from model context does not undo its delivery. Each new
run starts without a wait decision: a no-tool wake-up rings rather than
inheriting a prior wait.

The same check keeps the program status `working` (OSC 7501, which Rex reads)
while waiting. Pi reports a settled run as `done` after extensions handle
`agent_settled`, so on the next turn of the event loop the extension writes
its own `working` report, unless a new run has started by then. The terminal
sees `done` for a moment first; Rex-based urgency checks that wait for a
report to last (such as aerospace-workspaces) ignore it. Through pi-remote,
the remote Pi's report is forwarded like any other. `PI_PROGRAM_STATUS=0`
turns the report off, as it does Pi's own.

A parent applies the same completed-run check to a background child waiting
on its own nested tasks. It keeps the child running until its actual final
settlement, without a premature completion notice or runtime release. Sending
a new instruction starts an idle waiting child immediately; stopping a child
shuts down its runtime immediately so nested completion notices cannot restart
it. Its saved session remains resumable.

Errors still ring, and cancellation stays quiet. The native bell extension
writes only in TUI mode; RPC, JSON, and print modes receive no terminal bell
from it. Other RPC clients own their notification policy and need no special
footer handling. Pi-remote's blocking-dialog notifications remain separate.

### Message rendering

Outside grouped work blocks, background notices show the first line, up to
five more content lines, and a count of hidden lines. Grouped notices use
the same preview limit when the block is expanded. The full message remains
available to the model.

Other transcript clients can import `renderBackgroundMessage` from
`background/render.ts` and register it for the `background` custom-message type.
It has Pi's `MessageRenderer` signature: `(message, options, theme) => Component | undefined`
(the implementation always returns a `Text` component). This display-only module
imports no worker, process, session, or credential code and does not register any
tools or start activities. Import it instead of `background.ts` when only
rendering remote or saved messages.

### Active-task widget

The native TUI shows a bordered widget below the editor with elapsed time and
names for up to five running shells or agents, plus a count of additional tasks.
RPC sends the same data as plain `setWidget` string-array lines under the key
`background-running`, with `belowEditor` placement. Clients that support widgets
can show these lines directly; RPC does not support native component factories.
The widget updates once per second while tasks run and clears when the last task
finishes or stops, or when the session shuts down. JSON and print modes do not
start widget timers.

Terminal clients can import `BACKGROUND_WIDGET_ID` and
`renderBackgroundWidgetLines(lines, width, theme)` from `background/widget.ts` to
render RPC lines with the native borders and colors. `backgroundWidgetLines`
builds the plain payload from active `{ kind, name, startedAt }` objects. This
shared module loads no worker code and starts no processes or timers. The
renderer removes terminal controls, bounds output to the supplied terminal
width, and keeps unrecognized content as plain text.

### Background usage

The TUI footer and RPC `setStatus` output show a separate background cost, for
example `subagents: $0.360`. It uses the same three-decimal dollar format as the
parent cost in `codex-footer.ts`, without extra history markers. Both costs use
the theme's dim color.
`background_status` and `/background` show the detailed total with agent count,
tokens, and unavailable sessions; the tool's `details.backgroundUsage` contains
`{ agents, tokens, cost, unavailable }`. Each retained agent's listing row also
shows its own saved session cost, for example `Planner · $0.250`, excluding
nested agents. The overall total still includes nested and forgotten agents.
Pi's built-in token and cost totals still cover the parent session only. This
extension does not copy child usage into the parent transcript or change Pi's
accounting.

The total reads saved child session files, including nested children, forgotten
or pruned activities, pre-compaction history, and alternate branches within each
file. Explicit saved references identify children; generic `parentSession`
headers are not followed. Repeated references and symlink aliases count once.
Resuming a child adds its new saved usage without adding old usage again.
Completion notices label the child's own session usage as cumulative, not as a
per-run amount.

Usage refreshes on startup, completion, stop, and status requests. In TUI and RPC
modes it also refreshes every five seconds while saved references exist, even
when no local activity is running. Unchanged files use cached totals. JSON and
print modes expose totals through the status tool without starting a UI timer.
Missing, invalid, or unreadable files mark the total as incomplete instead of
claiming zero cost. Reading never repairs or rewrites a live child's history.
Only saved usage is observable: tokens spent in an interrupted stream that was
never persisted cannot be recovered from these files.

Costs come from each saved `usage.cost.total`, not from the currently selected
model's rates. Virtual routers record responses from physical models; provider
adjustments for fast/priority processing, discounts, long-context tiers, and
cache pricing must already be in that saved value. The background reader does
not apply another multiplier or reprice historical responses. Reasoning and
one-hour cache-write tokens are subsets of output and cache-write tokens; they
are not added again to the token total.

These are Pi/provider cost estimates, not a provider billing reconciliation.
Missing catalog rates can already be recorded as zero. Router classifiers,
automatic naming, image generation, and other extension-owned model calls are
included only if their owners persist usage in entries Pi counts. Usage that
was never saved cannot be inferred by this reader; its incomplete marker checks
unreadable/invalid history, not whether upstream prices or usage are complete.

Validation with Pi 1.0.4 and the current Isara provider found existing producer
limits: `model-switcher` discards Jev classifier usage; summary retries report
only the final attempt; failed/aborted cache-warming calls are not saved. Isara's
fast-mode wrapper prices the requested fast mode even if the upstream response
reports standard processing. These need fixes in their owners, not another
multiplier or inferred charge in the background reader.

New/reopened child runtimes read Isara's shared saved `/fast` preference through
normal provider discovery. Already-running children do not automatically reread
changes made by the parent; their own `/fast` command or session start reloads
it. Historical saved response costs remain unchanged either way.

With `pi-remote`, install/update the extension on the remote host and reload the
slot. The existing daemon forwards and retains `setStatus` updates, including
for reconnect; both the default client footer and Rowan's presentation footer
can display the total. No local background worker or new client adapter is
needed. For matching cost colors, update the local renderer checkout and use
`/reload-ui`; this does not restart remote Pi. The client's `/session` continues
to show the parent-only Pi totals.

Forked parents can reference the same children. Importing a child by session
path includes that child's whole saved history, including work done for another
parent. These are totals for referenced background sessions, not invoices for
work done exclusively during the current parent conversation. Session files
must remain on disk to retain their usage history.

### Storage and recovery

Each child saves its session under `<child cwd>/.pi/subagents/`. These files stay
outside Pi's normal session directory, so they do not appear in the default
`pi --resume` or `/resume` lists. Add `.pi/subagents/` to your project's
`.gitignore`; transcripts can contain private code and tool output. New session
files use owner-only permissions.

`background_start` returns a stable `agent-<session UUID>` ID, `sessionId`, and
absolute `sessionFile` path. The parent also saves the reference before launching
the child. The child's initial task, model, thinking level, and parent session
path are written before launch, rather than waiting for its first response.

When the parent session restarts, the extension restores references without
automatically running the children. Resume explicitly:

```json
{"id":"agent-<session UUID>","message":"Continue from the saved work. Check what completed before repeating any changes."}
```

Pass those arguments to `background_send`. Its `id` can also be the absolute
`.jsonl` session path, including from a different parent or after an activity was
pruned from memory. Resumption uses the child's saved model and thinking level,
not the resumed parent's current settings. Status and output tools accept the
same IDs and paths.

Idle child processes are released after five minutes, but their sessions remain
on disk. Parent shutdown stops its child processes without deleting their
sessions. Automatic pruning and `background_forget` only remove agent tracking
and runtime resources; they never delete child session files. Delete those files
manually when you no longer need the history, with no child using them.

### Writer safety and crash limits

A small runner takes a writer lock before Pi opens the saved session and holds it
until that child process exits. A second background agent cannot reopen a session
owned by a live process. After a hard crash, the lock can take ten seconds to
expire; retry `background_send` after that interval. Use `background_send` for
recovery: bare `pi --session` does not honor this extension's lock. Lock recovery
assumes local processes on the same host; it is not a distributed worker system.

Recovery restores completed saved messages, not an exact execution checkpoint.
Streaming text, queued instructions, and tool actions interrupted by a crash may
not have complete records. Check files or external systems before repeating a
side effect. Session persistence is not an exactly-once execution or power-loss
durability guarantee.

## Automatic session names

`auto-session-name.ts` names an unnamed session after a run settles, then updates
the title as the conversation grows. Pi's own session name appears in `/resume`,
the footer, and `pi-remote ls` for remote slots. Titles use normal words and
spaces, preserve Unicode, and contain at most 80 characters, for example
`Fix the login redirect loop`.

- After the first title, updates run at user turns 4, 8, 16, 32, and so on—not on
  every turn. Tool follow-ups do not count as user turns. Missed checkpoints are
  combined into one request, not replayed.
- Each compaction also triggers an update using its summary. Automatic
  compaction waits for retries and queued work to settle. A compaction and a
  turn checkpoint in the same run produce one request.
- Requests use bounded, visible user and assistant text from the active branch
  (no thinking, tool calls, or tool output). The first title includes the opening
  request; later titles use recent messages. Compaction updates combine the
  summary with retained and newer messages, including recovery replies. Later
  turn checkpoints use recent messages after that compaction, not its summary.
  Empty summaries and the placeholder from `pi-openai-server-compaction` fall
  back to the recent message excerpt.
- Each request generates a title from that context. The prompt does not include
  the current title or ask the model to preserve it. Replies longer than 12
  words are rejected instead of storing part of an answer as the title.
- `/name` stops automatic updates permanently for that session and cancels an
  in-progress request. This also applies if you choose the same title or clear
  it. Existing names without a saved automatic-ownership record, including
  names set before this version, are left alone.
- Ownership and the next checkpoint are saved in the session file, outside
  model context, so they survive restarts. Session changes, tree navigation,
  and shutdown discard in-progress results. Navigating back to an older branch
  does not repeat its compaction check.
- Requests run in the background. They do not delay new prompts, idle
  notifications, or compaction completion.
- A failure keeps the current title and shows at most one warning per Pi
  process. Unnamed sessions retry after the next settled run. Failed updates
  wait for the next checkpoint or compaction instead of retrying every turn.

By default the request goes to the physical model that wrote the latest reply.
That can be expensive, so pin a cheap model in `~/.pi/agent/auto-session-name.json`
(or under `PI_CODING_AGENT_DIR`):

```json
{ "model": "isara/claude-haiku-4-5-20251001" }
```

Add `"enabled": false` to turn naming off. The file is read on each attempt.

## Slack bot

`slack_bot_send_message` and `slack_bot_list_channels` call the Slack Web API
as the bot user. They read the bot token (`xoxb-...`) from the OS credential store under
the service name `pi-slack-bot-token`:

- **macOS:** login Keychain. Store the token with
  `security add-generic-password -s pi-slack-bot-token -a "$USER" -w`, and
  approve the Keychain prompt the first time Pi reads it.
- **Linux:** Secret Service (libsecret), keyed by service and account (your
  username). Store the token with
  `secret-tool store --label='Slack bot token' service pi-slack-bot-token account "$USER"`.

Both commands prompt for the token, so it does not appear in shell history.

`slack_bot_send_message` accepts a channel ID (`C…`, `D…`, `G…`), a user ID
(`U…`, which opens the bot's DM with that user), or the name of a channel the bot
has joined. Name lookup uses `users.conversations`, which lists only the bot's
channels. It does not use `conversations.list`: that method pages through every
channel in the workspace, which exceeds Slack's rate limit and returns HTTP 429.

## Slack thread watches

Ask an agent to watch a Slack thread, and each new reply arrives in its session
until you ask it to stop. One session can watch several threads. The agent
answers with `slack_bot_send_message`.

Two parts work together:

- **The Slack listener** (`slack-watch/listener/`) is one systemd user service
  per devbox. It is the only part that reads Slack. Slack pushes messages to it
  over Socket Mode, and it saves the replies in watched threads to
  `~/.local/share/pi-slack-watch/threads/`. It runs one listener because Slack
  sends each event to only one open connection of an app.
- **The extension** (`slack-watch/extension/`) gives the agent `slack_watch_thread` and
  `slack_unwatch_thread`. It lists the session's threads in
  `~/.local/share/pi-slack-watch/watches/` and delivers each saved reply that the
  session has not seen.

The listener does not lose replies when it restarts or its connection fails
silently. On start, after each reconnect, when a session adds a watch, and every
two minutes, it asks Slack for each watched thread's replies since the last one
it saved. If that finds a reply the open connection should have pushed, it opens
a new connection. systemd restarts it if it exits.

Watches and delivered replies are saved in the session file. A resumed session
restarts its watches and receives the replies posted while it was closed. A
forked session starts without watches, so two sessions do not answer the same
reply.

### Who can direct the agent

Each reply reaches the model as a user-role message whose first line, written by
the extension, names the author. Only a reply that Rowan typed is marked
`(owner)`: a message from Rowan's account with an app ID, such as one an agent
posted through the Slack MCP, is not. While a watch is active, a system prompt
section tells the model to treat owner replies like terminal input and everyone
else as an external user: it may collect information, answer, and take safe
read-only actions, but takes no action with side effects and reveals no
sensitive information unless Rowan asks. Set `PI_SLACK_OWNER_ID` to use another
owner.

### Setup

1. In the Slack app's settings, turn on Socket Mode and create an app-level
   token with `connections:write`. Under Event Subscriptions, subscribe the bot
   to `message.channels`, `message.groups`, `message.im` and `message.mpim`.
2. Store the app-level token (`xapp-...`) next to the bot token:
   `secret-tool store --label='Slack app token' service pi-slack-app-token account "$USER"`
   (macOS: `security add-generic-password -s pi-slack-app-token -a "$USER" -w`).
3. Run `slack-watch/listener/install.sh` from the installed checkout
   (`~/.pi/agent/git/github.com/rowantran/pi-extensions`). After `pi update`,
   run `systemctl --user restart pi-slack-listener`.
4. Invite the bot to each conversation to watch: `/invite @walle_rowanbot`.

### Code layout

Pi loads every top-level `*.ts` file in this package as an extension, so
`slack-watch.ts` only re-exports the extension. The code is in `slack-watch/`:

- `extension/` runs inside each Pi session: the tools, reply delivery, the owner
  rule and prompt policy, the message card and the panel.
- `listener/` runs on its own: `main.ts` holds the Slack connection and timers,
  `core.ts` decides which messages to save, and `install.sh` installs the service.
- `shared/` is all the two parts share: `contract.ts` defines the files on disk
  and the code that reads and writes them, and `slack-api.ts` is a small Slack
  Web API client. Both parts also read tokens with `slack-bot/token.ts`.

The extension and the listener never import each other.

The panel below the editor lists watched threads with links, and warns when the
listener is not running. Read the listener's log with
`journalctl --user -u pi-slack-listener`.

## Side conversations

`/side` works only in Pi's interactive terminal mode. It saves the conversation up
to the last completed turn as a new session file in
`~/.pi/agent/side-sessions/<workspace>/`. Side sessions stay out of the main
conversation's `/resume`. Then it starts a side agent on that file:

- **In a pi-remote slot**, it uses pi-remote's extension API. pi-remote starts a
  child slot with the same directory and Pi options as the current slot, and opens it
  in a Ghostty split next to the pane where you typed `/side`. `/side PROMPT` sends
  `PROMPT` as the side conversation's first message, once. The child slot stops with
  its parent, and 90 seconds after its last client leaves. If the slot or its pane
  does not open, `/side` says why.
- **Elsewhere**, it copies a command that starts a sandboxed side agent with
  `isara pi run -- --session <snapshot> --session-dir <side-sessions folder>`. Paste
  the command into another terminal pane. The prompt argument is not used here.

Before starting the side agent, `/side` appends one visible `side-boundary` context
message to the snapshot. The message tells the side agent that the history above it
is reference context from the main conversation, that it must not continue or retry
the main conversation's work, and that only later user messages are its task. It
also warns that the main agent can be changing the same files. Appending it does not
start a model turn. The message is modeled on the hidden boundary prompt in Codex's
`/side`, but it does not limit the side agent to read-only work.

A session that contains this message sets a `[side]` footer status, so you can
tell a side pane from the main one. This includes side sessions that you open
again with `/resume`. `codex-footer.ts` shows it on the top line, before the
session name, in the theme's `customMessageLabel` color.

## Pi Roam plugins

`roam/` has the parts of this setup that make sense in [Pi Roam](https://pi.dev/roam), Pi's web app. Pi Roam loads the
folders that `chord.plugins` in `package.json` names, and Pi loads the extensions that `pi.extensions` names, so neither
loads the other's. They share plain code such as `slack-bot/`, `slack-watch/` and `session-name/`.

- [`roam/auto-session-rename`](roam/auto-session-rename/README.md): automatic session titles.
- [`roam/bash-timeout`](roam/bash-timeout/README.md): a default and a longest timeout on every `bash` call.
- [`roam/browser-tab-bell`](roam/browser-tab-bell/README.md): the browser tab's title and bell.
- [`roam/custom-context-window`](roam/custom-context-window/README.md): the custom 400K context window on every model.
- [`roam/desktop-notifications`](roam/desktop-notifications/README.md): desktop notifications for finished sessions.
- [`roam/look-and-feel`](roam/look-and-feel/README.md): the terminal look and footer.
- [`roam/open-links-in-firefox`](roam/open-links-in-firefox/README.md): open external links in Firefox from Chrome's app.
- [`roam/session-switch-hotkeys`](roam/session-switch-hotkeys/README.md): Previous session and Next session commands.
- [`roam/sign-in-link-field`](roam/sign-in-link-field/README.md): a sign-in link field on the signed-out page.
- [`roam/slack-bot`](roam/slack-bot/README.md): the Slack bot's tools, thread watches and the Slack MCP sign-in.
- [`roam/worker-sandbox`](roam/worker-sandbox/README.md): a Gondolin micro-VM per project, with global and per-project folder, host and resource settings.

Name the repository in `~/.config/pi/server/default/pi.json`:

```json
{ "plugins": { "sources": ["git:github.com/rowantran/pi-extensions"] } }
```

After a push, run `pi-roam plugin update`. To work on the plugins, name a checkout's folder instead and run
`pi-roam apply` after each edit.

On a Linux server, `roam/install.sh` runs Pi Roam as a service that starts at boot and serves it on the tailnet. Run it
once per machine. It ends with the steps left to do by hand.

## Tests

With dependencies installed, run `npm test` (Node.js 22.19 or newer). The tests
cover assistant backgrounds across session switches, repeated lifecycle events,
and non-TUI sessions. Background-agent tests use offline fixture providers and
real RPC child processes to check discovery, persistence, parent restart/death,
child crashes, torn JSONL tails, writer exclusion, idle cleanup, and recovery.
They do not make external model requests. Auto-session-name tests cover naming,
model selection, the doubling schedule, compaction, durable ownership,
manual-name races, cancellation, and failures with a fake model registry. Offline
Pi runtime tests also check title updates, compaction, resume, manual ownership,
and non-blocking requests without network calls.
Model-switcher tests cover phase
routing, classifier failure/uncertainty, native model selection, context
preservation, and the real Pi runtime with offline fixture providers. The lockfile pins development
peers to the tested Pi version; Pi supplies its own host modules when loading the
installed extension.
