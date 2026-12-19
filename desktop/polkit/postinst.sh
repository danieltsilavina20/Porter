#!/usr/bin/env bash
set -euo pipefail

if [ -d /opt/MyPorter/resources ]; then
  APP_RES="/opt/MyPorter/resources"
elif [ -d /opt/myporter/resources ]; then
  APP_RES="/opt/myporter/resources"
else
  exit 0
fi

install -d -m 0755 /opt/myporter /usr/lib/myporter /usr/share/polkit-1/actions

install -D -m 0644 "$APP_RES/polkit/org.myporter.helper.policy" \
  /usr/share/polkit-1/actions/org.myporter.helper.policy || true
install -D -m 0755 "$APP_RES/polkit/myporter-helper" \
  /usr/lib/myporter/myporter-helper || true

ln -sfn "$APP_RES/engine" /opt/myporter/engine
ln -sfn "$APP_RES/tools" /opt/myporter/tools
chmod +x "$APP_RES/engine/myporter_engine.py" 2>/dev/null || true
