#!/usr/bin/env bash
set -euo pipefail

ROOT="${RPC_ROOT:-$HOME/.remote-proxy-control}"
BIN_DIR="$ROOT/bin"
STATE_DIR="$ROOT/state"
CONFIG_PATH="$ROOT/sing-box.json"
AGENT_PATH="$BIN_DIR/agent.sh"
SERVICE_NAME="remote-proxy-control"
SYSTEM_UNIT_PATH="/etc/systemd/system/${SERVICE_NAME}.service"
SYSTEM_GC_UNIT_PATH="/etc/systemd/system/${SERVICE_NAME}-heartbeat.service"
SYSTEM_GC_TIMER_PATH="/etc/systemd/system/${SERVICE_NAME}-heartbeat.timer"
USER_UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
USER_UNIT_PATH="$USER_UNIT_DIR/${SERVICE_NAME}.service"
USER_GC_UNIT_PATH="$USER_UNIT_DIR/${SERVICE_NAME}-heartbeat.service"
USER_GC_TIMER_PATH="$USER_UNIT_DIR/${SERVICE_NAME}-heartbeat.timer"
SERVICE_MODE_FILE="$STATE_DIR/service-mode"
HEARTBEAT_FILE="$STATE_DIR/heartbeat"
HEARTBEAT_TIMEOUT_SECONDS="${RPC_HEARTBEAT_TIMEOUT_SECONDS:-240}"

mkdir -p "$BIN_DIR" "$STATE_DIR"

json_escape() {
  python3 -c 'import json,sys; print(json.dumps(sys.stdin.read()))'
}

now_epoch() {
  date +%s
}

service_mode() {
  if [[ -f "$SERVICE_MODE_FILE" ]]; then
    cat "$SERVICE_MODE_FILE"
  else
    printf 'unknown'
  fi
}

can_use_sudo() {
  command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1
}

systemctl_cmd() {
  local mode
  mode="$(service_mode)"
  if [[ "$mode" == "system" ]]; then
    sudo -n systemctl "$@"
  else
    systemctl --user "$@"
  fi
}

journalctl_cmd() {
  local mode
  mode="$(service_mode)"
  if [[ "$mode" == "system" ]]; then
    sudo -n journalctl -u "${SERVICE_NAME}.service" "$@"
  else
    journalctl --user -u "${SERVICE_NAME}.service" "$@"
  fi
}

arch_tag() {
  local machine
  machine="$(uname -m)"
  case "$machine" in
    x86_64|amd64) printf 'amd64' ;;
    aarch64|arm64) printf 'arm64' ;;
    *) printf '%s' "$machine" ;;
  esac
}

download_latest_sing_box() {
  local arch api_url asset_url tmp_dir extracted
  arch="$(arch_tag)"
  api_url="https://api.github.com/repos/SagerNet/sing-box/releases/latest"
  asset_url="$(curl -fsSL "$api_url" | grep -Eo "https://[^\"]*sing-box-[0-9][^\"]*-linux-${arch}\.tar\.gz" | head -n 1)"

  if [[ -z "$asset_url" ]]; then
    echo "Unable to resolve sing-box release asset for linux-${arch}." >&2
    exit 1
  fi

  tmp_dir="$(mktemp -d)"
  trap 'rm -rf "$tmp_dir"' RETURN
  curl -fsSL "$asset_url" -o "$tmp_dir/sing-box.tar.gz"
  tar -xzf "$tmp_dir/sing-box.tar.gz" -C "$tmp_dir"
  extracted="$(find "$tmp_dir" -type f -name sing-box | head -n 1)"

  if [[ -z "$extracted" ]]; then
    echo "sing-box binary not found after extraction." >&2
    exit 1
  fi

  install -m 0755 "$extracted" "$BIN_DIR/sing-box"
}

ensure_binary() {
  if command -v sing-box >/dev/null 2>&1; then
    install -m 0755 "$(command -v sing-box)" "$BIN_DIR/sing-box"
    return
  fi

  if [[ -x "$BIN_DIR/sing-box" ]]; then
    return
  fi

  download_latest_sing_box
}

write_unit_content() {
  local target="$1"
  cat >"$target" <<EOF
[Unit]
Description=Remote Proxy Control sing-box
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=%h/.remote-proxy-control
ExecStart=%h/.remote-proxy-control/bin/sing-box run -c %h/.remote-proxy-control/sing-box.json
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
}

write_gc_service_content() {
  local target="$1"
  cat >"$target" <<EOF
[Unit]
Description=Remote Proxy Control heartbeat GC

[Service]
Type=oneshot
ExecStart=%h/.remote-proxy-control/bin/agent.sh gc-heartbeat
EOF
}

write_gc_timer_content() {
  local target="$1"
  cat >"$target" <<EOF
[Unit]
Description=Remote Proxy Control heartbeat timer

[Timer]
OnBootSec=2min
OnUnitActiveSec=2min
Unit=${SERVICE_NAME}-heartbeat.service

[Install]
WantedBy=timers.target
EOF
}

install_units_system() {
  local tmp_dir
  tmp_dir="$(mktemp -d)"
  trap 'rm -rf "$tmp_dir"' RETURN
  write_unit_content "$tmp_dir/${SERVICE_NAME}.service"
  write_gc_service_content "$tmp_dir/${SERVICE_NAME}-heartbeat.service"
  write_gc_timer_content "$tmp_dir/${SERVICE_NAME}-heartbeat.timer"
  sudo -n install -m 0644 "$tmp_dir/${SERVICE_NAME}.service" "$SYSTEM_UNIT_PATH"
  sudo -n install -m 0644 "$tmp_dir/${SERVICE_NAME}-heartbeat.service" "$SYSTEM_GC_UNIT_PATH"
  sudo -n install -m 0644 "$tmp_dir/${SERVICE_NAME}-heartbeat.timer" "$SYSTEM_GC_TIMER_PATH"
  sudo -n systemctl daemon-reload
  sudo -n systemctl enable "${SERVICE_NAME}-heartbeat.timer" >/dev/null 2>&1 || true
  sudo -n systemctl start "${SERVICE_NAME}-heartbeat.timer"
  printf 'system' >"$SERVICE_MODE_FILE"
}

install_units_user() {
  mkdir -p "$USER_UNIT_DIR"
  write_unit_content "$USER_UNIT_PATH"
  write_gc_service_content "$USER_GC_UNIT_PATH"
  write_gc_timer_content "$USER_GC_TIMER_PATH"
  systemctl --user daemon-reload
  systemctl --user enable "${SERVICE_NAME}-heartbeat.timer" >/dev/null 2>&1 || true
  systemctl --user start "${SERVICE_NAME}-heartbeat.timer"
  printf 'user' >"$SERVICE_MODE_FILE"
}

install_agent() {
  ensure_binary
  chmod +x "$AGENT_PATH"
  if can_use_sudo; then
    install_units_system
  else
    install_units_user
  fi
}

validate_config() {
  if [[ ! -f "$CONFIG_PATH" ]]; then
    echo "Config file missing at $CONFIG_PATH" >&2
    exit 1
  fi
  "$BIN_DIR/sing-box" check -c "$CONFIG_PATH"
}

enable_proxy() {
  touch "$HEARTBEAT_FILE"
  systemctl_cmd enable "${SERVICE_NAME}.service" >/dev/null 2>&1 || true
  systemctl_cmd restart "${SERVICE_NAME}.service"
}

disable_proxy() {
  systemctl_cmd disable "${SERVICE_NAME}.service" >/dev/null 2>&1 || true
  systemctl_cmd stop "${SERVICE_NAME}.service" >/dev/null 2>&1 || true
}

heartbeat() {
  printf '%s' "$(now_epoch)" >"$HEARTBEAT_FILE"
}

gc_heartbeat() {
  if [[ ! -f "$HEARTBEAT_FILE" ]]; then
    exit 0
  fi

  local last now age
  last="$(cat "$HEARTBEAT_FILE" 2>/dev/null || printf '0')"
  now="$(now_epoch)"
  age=$(( now - last ))

  if (( age > HEARTBEAT_TIMEOUT_SECONDS )); then
    disable_proxy
  fi
}

status_proxy() {
  local mode active enabled config_exists age fresh message
  mode="$(service_mode)"
  active=false
  enabled=false
  config_exists=false
  age=-1
  fresh=false
  message="Remote listener at 127.0.0.1:7890. Export inbound is not configured in this MVP."

  if [[ -f "$CONFIG_PATH" ]]; then
    config_exists=true
  fi

  if [[ "$mode" != "unknown" ]]; then
    if systemctl_cmd is-active --quiet "${SERVICE_NAME}.service"; then
      active=true
    fi
    if systemctl_cmd is-enabled --quiet "${SERVICE_NAME}.service"; then
      enabled=true
    fi
  fi

  if [[ -f "$HEARTBEAT_FILE" ]]; then
    local last now
    last="$(cat "$HEARTBEAT_FILE" 2>/dev/null || printf '0')"
    now="$(now_epoch)"
    age=$(( now - last ))
    if (( age <= HEARTBEAT_TIMEOUT_SECONDS )); then
      fresh=true
    fi
  fi

  cat <<EOF
{"installed":$([[ -x "$BIN_DIR/sing-box" ]] && printf true || printf false),"active":$active,"enabled":$enabled,"configExists":$config_exists,"serviceMode":"$mode","heartbeatAgeSeconds":$age,"heartbeatFresh":$fresh,"message":$(printf '%s' "$message" | json_escape)}
EOF
}

logs_proxy() {
  local lines="${1:-120}"
  journalctl_cmd -n "$lines" --no-pager
}

export_node() {
  cat <<EOF
Inbound export is not implemented in the MVP yet.
Planned phase 2:
- open sing-box inbound on the remote host
- generate device credentials
- export client-ready URI or private subscription
EOF
}

case "${1:-}" in
  install) install_agent ;;
  validate-config) validate_config ;;
  enable) enable_proxy ;;
  disable) disable_proxy ;;
  heartbeat) heartbeat ;;
  gc-heartbeat) gc_heartbeat ;;
  status) status_proxy ;;
  logs) shift; logs_proxy "${1:-120}" ;;
  export-node) export_node ;;
  *)
    echo "Usage: $0 {install|validate-config|enable|disable|heartbeat|gc-heartbeat|status|logs [lines]|export-node}" >&2
    exit 1
    ;;
esac
