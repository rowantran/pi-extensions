// The Slack bot kind, for every host (data only).

import {
	admin,
	arr,
	bool,
	editor,
	method,
	nul,
	obj,
	opt,
	SessionId,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { slackPlugin } from "./plugin.ts";

/** One thread a session watches. Slack timestamps are strings: they are ids, and lose digits as numbers. */
export const Watch = obj({
	session: SessionId,
	channel: str(),
	threadTs: str(),
	since: str(),
	cursor: str(),
	channelName: str(),
	label: str(),
	permalink: str(),
});
export type Watch = Static<typeof Watch>;

const Thread = obj({ session: SessionId, channel: str(), threadTs: str() });

export const SlackBot = slackPlugin.thing("bot", {
	version: 1,
	seed: { name: "Slack bot", input: {} },
	make: { atLeast: admin },
	input: obj({}),
	state: {
		watches: arr(Watch),
		/** Why replies aren't arriving (the listener service is down), else null. */
		problem: union([str(), nul()]),
	},
	methods: {
		send: method(
			obj({ channel: str({ min: 1 }), text: str({ min: 1 }), threadTs: opt(str()) }),
			obj({ channel: str(), ts: str() }),
		),
		channels: method(obj({}), arr(obj({ id: str(), name: str(), private: bool() }))),
		watch: method(Thread, Watch),
		unwatch: method(Thread, bool()),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["watches", "problem"], atLeast: viewer },
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: ["read", "send", "channels", "watch", "unwatch"],
			atLeast: viewer,
		},
		manage: { label: messages.message("tickManage"), for: "people", gives: ["read", "unwatch"], atLeast: editor },
	},
});
