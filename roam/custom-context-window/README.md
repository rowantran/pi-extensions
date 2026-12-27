# Custom context window

A 400,000-token context window for Claude, GPT and Gemini Neon models of the Isara provider, matching the CLI's `context-window.ts` extension. `context-window.ts` holds the rule, and `server.ts` contributes it to Isara's `ModelAdjustments` registry; other providers keep their own windows.
