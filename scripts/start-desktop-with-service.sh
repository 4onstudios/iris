#!/usr/bin/env bash
# Launcher for the Airis desktop app.
#
# The backend agent service is managed entirely by the Tauri application:
#   - spawned automatically on startup
#   - killed cleanly on app quit
#
# This script only validates that the required build artifacts are present
# before handing off to macOS `open`. There is no need to start (or stop)
# the service externally.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

find_app_path() {
  local candidates=(
    "$SCRIPT_DIR/Airis.app"
    "$SCRIPT_DIR/../Airis.app"
    "$ROOT_DIR/src-tauri/target/release/bundle/macos/Airis.app"
    "/Applications/Airis.app"
  )

  local candidate
  for candidate in "${candidates[@]}"; do
    if [[ -d "$candidate" ]]; then
      printf "%s\n" "$candidate"
      return 0
    fi
  done

  return 1
}

APP_PATH="$(find_app_path || true)"
if [[ -z "$APP_PATH" ]]; then
  echo "Airis.app not found." >&2
  echo "Build it first with: make build-desktop" >&2
  echo "Or place Start Airis.command next to Airis.app" >&2
  exit 1
fi

NODE_BIN="$APP_PATH/Contents/MacOS/node"
SERVER_BUNDLE="$APP_PATH/Contents/Resources/resources/server-bundle.cjs"

if [[ ! -x "$NODE_BIN" ]]; then
  echo "Bundled node sidecar not found at: $NODE_BIN" >&2
  echo "Rebuild with: make build-desktop" >&2
  exit 1
fi

if [[ ! -f "$SERVER_BUNDLE" ]]; then
  echo "Bundled server not found at: $SERVER_BUNDLE" >&2
  echo "Run: npm run bundle-server  then  make build-desktop" >&2
  exit 1
fi

echo "Opening Airis…"
open "$APP_PATH"
