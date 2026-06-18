#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUNDLE_DIR="$ROOT_DIR/src-tauri/target/release/bundle/macos"
LAUNCHER_SOURCE="$ROOT_DIR/scripts/start-desktop-with-service.sh"
LAUNCHER_DEST="$BUNDLE_DIR/Start Airis.command"

APP_PATH="$(find "$BUNDLE_DIR" -maxdepth 1 -type d -name '*.app' | head -n 1 || true)"

if [[ -z "$APP_PATH" || ! -d "$APP_PATH" ]]; then
  echo "Built app not found in: $BUNDLE_DIR" >&2
  echo "Run: make build-desktop" >&2
  exit 1
fi

cp "$LAUNCHER_SOURCE" "$LAUNCHER_DEST"
chmod +x "$LAUNCHER_DEST"

echo "Prepared desktop distribution assets:"
echo "  App:      $APP_PATH"
echo "  Launcher: $LAUNCHER_DEST"
echo ""
echo "Zip or distribute the macos folder contents together if you want the launcher included."
