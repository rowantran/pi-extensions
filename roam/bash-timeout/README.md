# Bash timeout

A timeout on every `bash` call. Pi Roam's `bash` has none unless the model sets one, so a command that stalls can hold a session for hours.

| Conversation | No `timeout` set | Longest `timeout` |
|---|---|---|
| Main agent | 120 seconds | 600 seconds |
| Subagent | 600 seconds | 1,800 seconds |

A longer `timeout` is lowered to the longest one; a shorter one stays as it is. The limits also hold for `bash` calls inside code mode scripts. A command that runs out of time is stopped with the processes it started, and the model gets its output so far and `Command timed out after 120 seconds`. A prompt section tells the model its limits and what to do with longer work.

The limits are for one `bash` call, not for a whole script: a script that runs many commands, or waits for a subagent, can take longer. Terminals are not limited. The plugin applies to every session; to change the limits, edit `limits.ts`.
