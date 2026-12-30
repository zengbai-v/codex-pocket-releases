#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
if [[ -f app/station.cjs ]]; then cd app; fi
export POCKET_HOME="${POCKET_HOME:-$HOME/.pocket-workstation}"
export PATH="$PWD/bin:$PATH"
unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
unit=pocket-workstation
case "${1:-}" in
 node|admin|invite|backup|rollback) exec ./bin/node station.cjs "$@";;
 claim)
  read -rsp 'Single-use invitation: ' code; echo
  printf '%s' "$code" | ./bin/node station.cjs claim "$2" "$3";;
 run) exec ./bin/node server.cjs;;
 doctor)
  ./bin/node station.cjs check
  if grep -q '"role": "node"' "$POCKET_HOME/node.json"; then codex login status; fi
  systemctl --user is-active "$unit" ;;
 enable)
  ./bin/node station.cjs check
  mkdir -p "$unit_dir"
  cat > "$unit_dir/$unit.service" <<EOF
[Unit]
Description=Pocket Workstation
After=network.target
[Service]
WorkingDirectory=$PWD
Environment="POCKET_HOME=$POCKET_HOME"
Environment="PATH=$PATH"
ExecStart="$PWD/bin/node" server.cjs
Restart=on-failure
RestartSec=8
UMask=0077
StandardOutput=null
[Install]
WantedBy=default.target
EOF
  if [[ -f "$POCKET_HOME/tunnel.token" ]]; then
   cf=$(command -v cloudflared)
   cat > "$unit_dir/$unit-tunnel.service" <<EOF
[Unit]
Description=Pocket dedicated tunnel
After=$unit.service
[Service]
ExecStart="$cf" tunnel --no-autoupdate run --token-file "$POCKET_HOME/tunnel.token"
Restart=on-failure
RestartSec=8
[Install]
WantedBy=default.target
EOF
  fi
  systemctl --user daemon-reload
  systemctl --user enable "$unit"
  systemctl --user restart "$unit"
  if [[ -f "$POCKET_HOME/tunnel.token" ]]; then systemctl --user enable --now "$unit-tunnel"; fi;;
 uninstall)
  for name in "$unit-tunnel" "$unit"; do
   if [[ -f "$unit_dir/$name.service" ]]; then
    systemctl --user disable --now "$name"
    mv "$unit_dir/$name.service" "$unit_dir/$name.service.disabled-$(date +%s)"
   fi
  done
  systemctl --user daemon-reload;;
 *) echo 'node HOST NAME [LEGACY_JSON] | admin HOST NAME | claim ADMIN_HOST NAME | invite | backup | rollback BACKUP | run | enable | doctor | uninstall'; exit 2;;
esac
