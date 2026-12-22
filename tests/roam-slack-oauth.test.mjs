import assert from "node:assert/strict";
import { test } from "node:test";
import { clientOf, returnedBy } from "../roam/slack/oauth.ts";

const callback = "http://localhost:19876/callback";

test("the client needs an id, a secret and a callback", () => {
	const oauth = { clientId: "1.2", clientSecret: "s", callbackUrl: callback, scope: "search:read.public" };
	const file = (value) => JSON.stringify({ mcpServers: { slack: { url: "x", oauth: value } } });
	assert.deepEqual(clientOf(file(oauth)), oauth);
	assert.equal(clientOf(file({ ...oauth, clientSecret: undefined })), undefined);
	assert.equal(clientOf("{}"), undefined);
});

test("only the client's own callback address gives a code", () => {
	assert.deepEqual(returnedBy(` ${callback}?code=c&state=s \n`, callback), { kind: "code", code: "c", state: "s" });
	assert.equal(returnedBy(`${callback}?error=access_denied&state=s`, callback).kind, "denied");
	assert.equal(returnedBy("https://evil.example/callback?code=c&state=s", callback).kind, "other");
	assert.equal(returnedBy(`${callback}?state=s`, callback).kind, "other");
	assert.equal(returnedBy("c", callback).kind, "other");
});
