// On a session's worker: its automatic title (`session-naming-worker.ts`), and what it cost, for the footer. Durable
// keeps each conversation's spend, and a subagent is a conversation of the session with a name in its settings (an
// archived one too).

import { defineFacet, until } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess, UsageDoc } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { SessionCost } from "./contract.ts";
import { costOf } from "./cost.ts";
import { serveSessionNaming } from "./session-naming-worker.ts";

/** How often the cost is read again while a page shows it. */
const COST_MS = 2_000;

export default defineFacet((host) => {
	serveSessionNaming(host);
	host.serve(
		SessionCost,
		({ conversation }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const cost = self.writable({ own: 0, subagents: 0, count: 0 });
			self.onLive(async (ctx) => {
				const open = (await until(harness, (found) => found !== undefined, ctx))!;
				const read = async (key: typeof conversation) =>
					costOf(await open.durable.snapshot(UsageDoc, conversationId(key), ctx));
				while (ctx.abortSignal?.aborted !== true && !open.closing) {
					const known = settings.value?.known === true ? settings.value : undefined;
					const own = await read(conversation);
					let subagents = 0;
					let count = 0;
					// A subagent's own footer shows what it alone cost.
					if (known?.conversations.get(conversation)?.name === undefined) {
						for (const [key, { name }] of known?.conversations ?? []) {
							if (name === undefined) continue;
							subagents += await read(key);
							count++;
						}
					}
					const before = cost.value;
					if (before.own !== own || before.subagents !== subagents || before.count !== count)
						cost.set({ own, subagents, count });
					await new Promise((resolve) => setTimeout(resolve, COST_MS));
				}
			});
			return { cost: () => self.derive([cost], ([now]) => now) };
		},
		{ admit: admitBySessionAccess(SessionCost) },
	);
});
