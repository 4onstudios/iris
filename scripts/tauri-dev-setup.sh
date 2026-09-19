#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# make desktop/tauri:dev:setup can run under a non-login shell whose PATH
# doesn't have Homebrew's node ahead of a stale /usr/local/bin/node. That
# stale Node can predate ESM import attributes (`with { type: "json" }`),
# which webpack-dev-server relies on, breaking every process this script
# spawns (including Tauri's beforeDevCommand). Resolve a Node that satisfies
# the repo's minimum engine version and put it first on PATH before anything
# else runs.
required_major=22

resolve_node_dir() {
  local dir
  # Prefer a portable (statically-linked) Node over whatever's already on
  # PATH or Homebrew's install. Homebrew's Node is dynamically linked
  # against versioned shared libs (e.g. @rpath/libnode.*), which crashes
  # with a dyld error once copied into src-tauri/binaries/ as the Tauri
  # sidecar (see scripts/setup-sidecar.mjs's portability check). Checking
  # these known-portable locations first avoids that failure without
  # requiring the caller's shell to be preconfigured.
  for dir in \
    "$HOME/.local/node-v22.13.0-darwin-arm64/bin" \
    "$HOME/.local/node-v22.13.0-darwin-x64/bin" \
    "$(command -v node >/dev/null 2>&1 && dirname "$(command -v node)" || true)" \
    /opt/homebrew/bin \
    /opt/homebrew/opt/node/bin \
    /usr/local/opt/node/bin \
    /usr/local/bin
  do
    [ -n "$dir" ] || continue
    [ -x "$dir/node" ] || continue
    local major
    major="$("$dir/node" -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/')"
    if [ -n "$major" ] && [ "$major" -ge "$required_major" ] 2>/dev/null; then
      echo "$dir"
      return 0
    fi
  done
  return 1
}

if node_dir="$(resolve_node_dir)"; then
  export PATH="$node_dir:$PATH"
else
  echo "[tauri-dev-setup] Warning: no Node >= v${required_major} found on known paths; using PATH as-is." >&2
fi

echo "[tauri-dev-setup] Using node: $(command -v node) ($(node -v 2>/dev/null || echo unknown))"

bash "$SCRIPT_DIR/cleanup-tauri-dev.sh"
npm run desktop:setup
npm run tauri -- dev
