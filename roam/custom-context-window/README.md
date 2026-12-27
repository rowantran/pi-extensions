# Custom context window

A 400,000-token context window for every chat model, matching the CLI's `context-window.ts` extension: any window above 400,000 is capped to 400,000, GPT's 272,000 default is raised to 400,000, and smaller limits stay as they are. `context-window.ts` holds the shared rule.

Isara's models are adjusted through that plugin's `ModelAdjustments` (`server.ts`). Every configurable provider (pi-ai's built-in providers such as OpenRouter, Anthropic, OpenAI and Google, and compatible endpoints) gets a `contextWindow` override per model (`provider-override-sync.ts`), kept in step while any session holds the provider interface part. Providers without configuration (Radius) and other plugin kinds without an adjustment hook are unchanged.

The override sync is wired across the plugin's facets: `override-sync-contract.ts` declares the shared server sync object and the worker's handle, `server.ts` serves them and runs the sync, and `worker.ts` has the provider-interface part that holds the handle while a session's models are held.
