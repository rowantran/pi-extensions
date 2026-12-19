import { execFile } from "node:child_process";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";

export const TOKEN_SERVICE = "pi-slack-bot-token";
/** The app-level token (`xapp-...`) that opens Socket Mode connections for the Slack listener. */
export const APP_TOKEN_SERVICE = "pi-slack-app-token";

interface TokenKind {
	service: string;
	/** What the token is, in error messages and in the store's label. */
	label: string;
}

const BOT_TOKEN: TokenKind = { service: TOKEN_SERVICE, label: "Slack bot token" };
const APP_TOKEN: TokenKind = { service: APP_TOKEN_SERVICE, label: "Slack app token" };

export interface TokenCommand {
	command: string;
	args: string[];
	store: string;
}

function defaultAccount(): string {
	return process.env.USER || process.env.LOGNAME || userInfo().username;
}

/** Returns the OS credential-store command that prints a Slack token (the bot token by default). */
export function tokenCommand(
	platform: NodeJS.Platform = process.platform,
	account: string = defaultAccount(),
	home: string = homedir(),
	service: string = TOKEN_SERVICE,
): TokenCommand {
	if (platform === "darwin") {
		return {
			command: "/usr/bin/security",
			args: [
				"find-generic-password",
				"-s",
				service,
				"-w",
				join(home, "Library/Keychains/login.keychain-db"),
			],
			store: "macOS login Keychain",
		};
	}

	if (platform === "linux") {
		return {
			command: "secret-tool",
			args: ["lookup", "service", service, "account", account],
			store: "Linux Secret Service (secret-tool)",
		};
	}

	throw new Error(`Slack tokens cannot be read on unsupported platform ${platform}.`);
}

function setupHint(platform: NodeJS.Platform, account: string, kind: TokenKind): string {
	if (platform === "linux") {
		return `Store it with: secret-tool store --label='${kind.label}' service ${kind.service} account ${account}`;
	}
	return `Approve the Keychain prompt and confirm that service ${kind.service} exists.`;
}

export function getBotToken(
	signal?: AbortSignal,
	platform: NodeJS.Platform = process.platform,
	account: string = defaultAccount(),
): Promise<string> {
	return readToken(BOT_TOKEN, signal, platform, account);
}

export function getAppToken(signal?: AbortSignal): Promise<string> {
	return readToken(APP_TOKEN, signal, process.platform, defaultAccount());
}

function readToken(
	kind: TokenKind,
	signal: AbortSignal | undefined,
	platform: NodeJS.Platform,
	account: string,
): Promise<string> {
	return new Promise((resolve, reject) => {
		let settled = false;
		const finish = (error?: Error, token?: string) => {
			if (settled) return;
			settled = true;
			signal?.removeEventListener("abort", onAbort);
			if (error) reject(error);
			else resolve(token ?? "");
		};

		let spec: TokenCommand;
		try {
			spec = tokenCommand(platform, account, homedir(), kind.service);
		} catch (error) {
			reject(error);
			return;
		}

		const child = execFile(
			spec.command,
			spec.args,
			{ encoding: "utf8", timeout: 120_000, maxBuffer: 64 * 1024 },
			(error, stdout) => {
				if (error) {
					finish(
						new Error(
							`Could not retrieve the ${kind.label} from the ${spec.store}. ${setupHint(platform, account, kind)}`,
						),
					);
					return;
				}

				const token = stdout.trim();
				if (!token) {
					finish(new Error(`The ${kind.label} in the ${spec.store} is empty.`));
					return;
				}
				finish(undefined, token);
			},
		);

		const onAbort = () => {
			child.kill();
			finish(new Error("Slack operation cancelled."));
		};
		if (signal?.aborted) onAbort();
		else signal?.addEventListener("abort", onAbort, { once: true });
	});
}
