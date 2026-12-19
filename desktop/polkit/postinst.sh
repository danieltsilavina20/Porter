#!/usr/bin/env bash
set -euo pipefail

if [ -d /opt/MyPorter ]; then
  APP_DIR="/opt/MyPorter"
elif [ -d /opt/myporter ]; then
  APP_DIR="/opt/myporter"
else
  exit 0
fi

APP_RES="$APP_DIR/resources"
APP_BIN="$APP_DIR/myporter"

# 1. Restore Chromium SUID sandbox permissions (overridden when custom afterInstall is used)
if [ -f "$APP_DIR/chrome-sandbox" ]; then
  chown root:root "$APP_DIR/chrome-sandbox"
  chmod 4755 "$APP_DIR/chrome-sandbox"
fi

# 2. Allow unprivileged user namespaces for Electron on Ubuntu 24.04 / 24.10 / 25.04 / 25.10 (AppArmor 4)
if [ -f /etc/apparmor.d/abi/4.0 ] && [ -x "$APP_BIN" ]; then
  cat > /etc/apparmor.d/myporter <<EOF
abi <abi/4.0>,
include <tunables/global>

profile myporter $APP_BIN flags=(unconfined) {
  userns,

  include if exists <local/myporter>
}
EOF
  if command -v apparmor_parser >/dev/null 2>&1; then
    apparmor_parser -r /etc/apparmor.d/myporter || true
  fi
fi

# 3. Install Polkit policy, dedicated privileged helper, and offline tool symlinks
install -d -m 0755 /opt/myporter /usr/lib/myporter /usr/share/polkit-1/actions

if [ -f "$APP_RES/polkit/org.myporter.helper.policy" ]; then
  install -D -m 0644 "$APP_RES/polkit/org.myporter.helper.policy" \
    /usr/share/polkit-1/actions/org.myporter.helper.policy || true
fi

if [ -f "$APP_RES/polkit/myporter-helper" ]; then
  install -D -m 0755 "$APP_RES/polkit/myporter-helper" \
    /usr/lib/myporter/myporter-helper || true
fi

if [ -d "$APP_RES/engine" ]; then
  ln -sfn "$APP_RES/engine" /opt/myporter/engine
  chmod +x "$APP_RES/engine/myporter_engine.py" 2>/dev/null || true
fi

if [ -d "$APP_RES/tools" ]; then
  ln -sfn "$APP_RES/tools" /opt/myporter/tools
fi

if [ -x "$APP_BIN" ]; then
  ln -sfn "$APP_BIN" /usr/bin/myporter
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q || true
fi
