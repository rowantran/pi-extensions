#!/usr/bin/env bash
# Run Pi Roam's server on this Linux machine as a systemd user service that starts at boot, and give it an HTTPS address
# on the tailnet. Run it once per machine, after installing Pi Roam (https://pi.dev/download), and again after moving
# pi-roam or changing the login shell. Safe to repeat. It restarts nothing that already runs.
#
#   ROAM_PORT   the local port, and the HTTPS port on the tailnet (default 8799, Pi Roam's own)
set -euo pipefail

port="${ROAM_PORT:-8799}"
unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
unit="$unit_dir/pi-roam.service"
roam="$(command -v pi-roam || echo "$HOME/.local/bin/pi-roam")"
shell="$(getent passwd "$USER" | cut -d: -f7)"

if [[ ! -x "$roam" ]]; then
	echo "pi-roam isn't installed: see https://pi.dev/download" >&2
	exit 1
fi

mkdir -p "$unit_dir"
# A login shell, so sessions get the PATH and variables a terminal has (the Isara models' key and proxy among them).
cat >"$unit" <<UNIT
[Unit]
Description=Pi Roam server
After=network-online.target

[Service]
ExecStart=$shell -lc 'exec $roam server --port $port'
Restart=on-failure
RestartSec=5
TimeoutStopSec=30

[Install]
WantedBy=default.target
UNIT

# Keep user services running without an open login session.
loginctl enable-linger "$USER" 2>/dev/null || echo "Could not enable linger; the server stops when you log out." >&2
systemctl --user daemon-reload
systemctl --user enable --now pi-roam.service
echo "Service: $unit ($(systemctl --user is-active pi-roam.service))"

if ! command -v tailscale >/dev/null; then
	echo "No Tailscale here: Pi Roam answers on http://127.0.0.1:$port only."
	exit 0
fi
host="$(tailscale status --json | python3 -c 'import json, sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
served="$(tailscale serve status --json | python3 -c '
import json, sys
web = (json.load(sys.stdin) or {}).get("Web") or {}
found = [site for name, site in web.items() if name.endswith(":" + sys.argv[1])]
print(found[0].get("Handlers", {}).get("/", {}).get("Proxy", "something else") if found else "")
' "$port")"
case "$served" in
"") sudo tailscale serve --bg --https="$port" "http://127.0.0.1:$port" >/dev/null ;;
"http://127.0.0.1:$port") ;;
*)
	echo "Tailscale already serves $served on port $port; left as it is. Set ROAM_PORT to another." >&2
	exit 1
	;;
esac

cat <<NEXT
Address: https://$host:$port (tailnet only)

Left to do by hand, once:
  1. Run pi-roam for a sign-in link, and open it. In Settings, Public address, add $host:$port.
  2. Sign in to the MCP servers: a session's Settings, mcp.json. Slack is in Settings, Slack MCP.
  3. For Slack thread watches, run slack-watch/listener/install.sh.
NEXT
