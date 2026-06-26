#!/usr/bin/env bash
set -euo pipefail

# Best-effort cleanup for stale desktop dev processes that can hold
# Cargo/webpack locks or old sidecar ports between restarts.
kill_matches() {
  local pattern="$1"
  if pgrep -f "$pattern" >/dev/null 2>&1; then
    echo "[cleanup] stopping processes matching: $pattern"
    pkill -f "$pattern" || true
  fi
}

kill_matches "node .*tauri dev"
kill_matches "target/debug/app"
kill_matches "webpack serve --config ./webpack.config.ts"
kill_matches "server-bundle.cjs"

# Give the OS a moment to release locks/ports.
sleep 1

echo "[cleanup] done"
