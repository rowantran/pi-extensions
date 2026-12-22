// The Slack sign-in and the MCP server that uses it. The mcp plugin's sign-in sources are its way for a plugin to bring a
// sign-in of its own: the source fixes the address, so the token goes to Slack alone. The token is kept in Secrets.
//
// Slack's user token has no expiry and no refresh token here (the client doesn't rotate), so nothing refreshes it.

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
	bool,
	contribute,
	type Ctx,
	type FacetHost,
	invalid,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	str,
	ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import {
	completeMcpSignIn,
	makeThing,
	OAuthError,
	type McpOAuthServerStore,
	type McpOAuthState,
	startMcpSignIn,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { McpSignInSources } from "@earendil-works/pi-roam/v1/server/mcp";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { SlackAccount } from "./contract.ts";
import { messages } from "./messages.ts";
import { clientOf, configValue, returnedBy } from "./oauth.ts";
import { slackPlugin } from "./plugin.ts";

const SLACK_MCP = "https://mcp.slack.com/mcp";
const SOURCE = "rowan.slack";
const SERVER_KEY = slackPlugin.id("mcp");
const CLIENT_FILE = join(homedir(), ".pi/agent/mcp.json");

/** Which secret holds the token (`null`: signed out), and the account thing it is bound to. */
const Kept = obj({ secret: union([nul(), obj({ thing: ThingId, token: str() })]) });
const KeptDocument = slackPlugin.document("account", {
	schema: Kept,
	version: 1,
	initial: () => ({ secret: null }),
	persist: true,
	checkpointWhen: () => true,
});

/** The one Slack sign-in. Server code of this plugin only: it checks no caller. */
const SlackSignIn = slackPlugin.local("sign-in", {
	version: 1,
	params: {},
	members: {
		signedIn: bool(),
		/** The token, or null while signed out. */
		token: method(obj({}), union([str(), nul()])),
		start: method(obj({}), obj({ url: str() })),
		finish: method(obj({ thing: ThingId, address: str() })),
		signOut: method(obj({})),
	},
});

type Started = Extract<Awaited<ReturnType<typeof startMcpSignIn>>, { kind: "redirect" }>;
type Pending = {
	readonly options: Parameters<typeof startMcpSignIn>[0];
	readonly authorization: Started;
	readonly store: McpOAuthServerStore;
};

export function serveSlackAccount(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SlackSignIn, (_params, self) => {
		const kept = self.document(KeptDocument);
		const secrets = self.get(Secrets, {});
		const things = self.get(Things, {});
		let pending: Pending | undefined;

		const keep = async (secret: typeof kept.value.secret, ctx: Ctx<PiRoamPrincipal>) => {
			const before = kept.value.secret;
			await self.tx(async (tx) => {
				(await tx.draft(kept)).secret = secret;
			}, ctx);
			if (before !== null) await secrets.remove({ thing: before.thing, token: before.token }, ctx);
		};
		return {
			signedIn: self.derive([kept], ([{ secret }]) => secret !== null),
			token: async (_args, ctx) => {
				const { secret } = kept.value;
				if (secret === null) return null;
				return withSecret(secrets, secret, (value) => new TextDecoder().decode(value), ctx);
			},
			start: async (_args, ctx) => {
				const client = await readFile(CLIENT_FILE, "utf8").then(clientOf, () => undefined);
				if (client === undefined) throw refused("noClient");
				const { callbackUrl, ...settings } = client;
				// The CLI's config names where the secret is; the secret itself isn't in it.
				const clientSecret = await configValue(client.clientSecret);
				if (clientSecret === undefined) throw refused("noSecret");
				settings.clientSecret = clientSecret;
				const store = memoryStore();
				const options = { serverUrl: SLACK_MCP, store, settings, clientName: "Pi", redirectUrl: callbackUrl };
				const authorization = await startMcpSignIn({
					...options,
					...(ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal }),
				});
				// A fresh store has no tokens to refresh, so the browser step always follows.
				if (authorization.kind !== "redirect") throw refused("exchangeFailed");
				pending = { options, authorization, store };
				return { url: authorization.authorizationUrl };
			},
			finish: async ({ thing, address }, ctx) => {
				const now = pending;
				if (now === undefined) throw refused("expired");
				const returned = returnedBy(address, now.options.redirectUrl);
				if (returned.kind === "other") throw refused("badAddress");
				pending = undefined;
				if (returned.kind === "denied") throw refused("denied");
				const { code, state } = returned;
				try {
					await completeMcpSignIn({ ...now.options, authorization: now.authorization, response: { code, state } });
				} catch (error) {
					// Slack's error code alone: its other words may echo what was sent.
					const code = error instanceof OAuthError && /^\w{1,60}$/.test(error.code) ? error.code : "no_answer";
					throw invalid("args", `rowan.slack: exchangeFailed ${code}`, {
						message: messages.message("exchangeRefused", code),
					});
				}
				const accessToken = (await now.store.load())?.tokens?.access_token;
				if (accessToken === undefined) throw refused("exchangeFailed");
				const value = new TextEncoder().encode(accessToken);
				await keep({ thing, token: await secrets.put({ thing, value }, ctx) }, ctx);
				// Kept under a key: signing in again answers the server that stands.
				await makeThing(
					things,
					McpServerKind,
					{
						workspace: await things.pi({}, ctx),
						name: "slack",
						input: { transport: { kind: "http", url: SLACK_MCP }, source: SOURCE },
						by: { kind: "plugin", plugin: slackPlugin.name },
						key: SERVER_KEY,
					},
					ctx,
				);
				return null;
			},
			signOut: async (_args, ctx) => {
				pending = undefined;
				await keep(null, ctx);
				return null;
			},
		};
	});

	contribute(host, slackPlugin.id("mcp-source"), (self) => {
		const signIn = self.get(SlackSignIn, {});
		const changes = self.writable(0);
		self.on(signIn.signedIn, async () => changes.set(changes.value + 1));
		self.contribute(McpSignInSources, [
			{
				source: SOURCE,
				maker: slackPlugin.name,
				label: messages.message("mcpSource"),
				signedOut: messages.message("mcpSignedOut"),
				url: () => SLACK_MCP,
				token: async (context) => (await signIn.token({}, context)) ?? undefined,
				changes,
				// Deleted by hand: the next sign-in makes it again.
				gone: async () => {},
			},
		]);
	});

	thingServer(host, SlackAccount, {
		implement: ({ thing, self }) => {
			const signIn = self.get(SlackSignIn, {});
			return {
				signedIn: () => self.derive([signIn.signedIn], ([now]) => now),
				start: (_args, ctx) => signIn.start({}, ctx),
				finish: ({ address }, ctx) => signIn.finish({ thing, address }, ctx),
				signOut: (_args, ctx) => signIn.signOut({}, ctx),
			};
		},
	});
}

function refused(why: "noClient" | "noSecret" | "badAddress" | "denied" | "expired" | "exchangeFailed") {
	return invalid("args", `rowan.slack: ${why}`, { message: messages.message(why) });
}

function memoryStore(): McpOAuthServerStore {
	let state: McpOAuthState | undefined;
	return {
		load: () => (state === undefined ? undefined : structuredClone(state)),
		save: (next) => {
			state = structuredClone(next);
		},
		withRefreshLock: (run) => run(),
	};
}
