#!/usr/bin/env bash
set -euo pipefail

install -D -m 0644 /opt/MyPorter/resources/polkit/org.myporter.helper.policy \
  /usr/share/polkit-1/actions/org.myporter.helper.policy || true
install -D -m 0755 /opt/MyPorter/resources/polkit/myporter-helper \
  /usr/lib/myporter/myporter-helper || true
ln -sf /opt/MyPorter/resources/engine /opt/myporter/engine 2>/dev/null || true
ln -sf /opt/MyPorter/resources/tools /opt/myporter/tools 2>/dev/null || true
