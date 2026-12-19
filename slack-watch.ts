/**
 * Pi entry point for Slack thread watches. Pi loads every top-level *.ts file in this package as an
 * extension, so this file only points at the code, which lives in slack-watch/:
 *
 *   slack-watch/extension/  runs inside each Pi session (tools, delivery, prompt policy, panel)
 *   slack-watch/listener/   runs on its own as a systemd user service; the only part that reads Slack
 *   slack-watch/shared/     the contract between them (files on disk) and a Slack API client
 */
export { default } from "./slack-watch/extension/index.ts";
