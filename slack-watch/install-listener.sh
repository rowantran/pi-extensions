#!/usr/bin/env bash
# Install and start the Slack listener as a systemd user service that survives logouts and restarts itself.
# Run it again after moving this checkout or changing Node.js; `pi update` needs only a restart:
#   systemctl --user restart pi-slack-listener
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
node="$(command -v node)"
unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$unit_dir"

cat >"$unit_dir/pi-slack-listener.service" <<EOF
[Unit]
Description=Slack listener for Pi thread watches (slack-watch)
After=network-online.target

[Service]
ExecStart=$node $here/listener.ts
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
EOF

# Keep user services running without an open login session.
loginctl enable-linger "$USER" 2>/dev/null || echo "Could not enable linger; the listener stops when you log out." >&2
systemctl --user daemon-reload
systemctl --user enable --now pi-slack-listener.service
systemctl --user restart pi-slack-listener.service
systemctl --user --no-pager status pi-slack-listener.service | head -5
