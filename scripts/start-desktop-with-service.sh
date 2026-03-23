#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
SERVICE_LOG="${TMPDIR:-/tmp}/iris-agent-service.log"
SERVICE_PID_FILE="${TMPDIR:-/tmp}/iris-agent-service.pid"
HEALTH_URL="http://127.0.0.1:8080/api/agent/keys"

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
  exit 1
fi

if [[ ! -f "$SERVER_BUNDLE" ]]; then
  echo "Bundled server not found at: $SERVER_BUNDLE" >&2
  exit 1
fi

service_running=0
if lsof -nP -iTCP:8080 -sTCP:LISTEN >/dev/null 2>&1; then
  service_running=1
  echo "Backend service already running on 127.0.0.1:8080"
else
  echo "Starting backend service on 127.0.0.1:8080"
  nohup env PORT=8080 NODE_ENV=production TAURI_BUNDLED=1 \
    "$NODE_BIN" "$SERVER_BUNDLE" >"$SERVICE_LOG" 2>&1 &
  echo $! >"$SERVICE_PID_FILE"
fi

echo "Waiting for backend health check..."
for _ in {1..30}; do
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
    echo "Backend is ready"
    echo "Opening desktop app"
    open "$APP_PATH"
    exit 0
  fi
  sleep 1
done

echo "Backend failed to become ready" >&2
if [[ $service_running -eq 0 && -f "$SERVICE_PID_FILE" ]]; then
  echo "Service log: $SERVICE_LOG" >&2
  echo "Service pid: $(cat "$SERVICE_PID_FILE")" >&2
fi
exit 1
