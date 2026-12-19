#!/usr/bin/env bash
set -euo pipefail

# Register executable engine script & update desktop/icon caches
if [ -f /opt/myporter/engine/myporter_engine.py ]; then
  chmod 0755 /opt/myporter/engine/myporter_engine.py || true
fi

if [ -f /opt/myporter/desktop/myporter_desktop.py ]; then
  chmod 0755 /opt/myporter/desktop/myporter_desktop.py || true
fi

if [ -f /usr/lib/myporter/myporter-helper ]; then
  chmod 0755 /usr/lib/myporter/myporter-helper || true
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q || true
fi

if command -v gtk-update-icon-cache >/dev/null 2>&1 && [ -d /usr/share/icons/hicolor ]; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
