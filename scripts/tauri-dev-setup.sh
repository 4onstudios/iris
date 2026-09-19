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
required_version="22.13.0"

resolve_node_dir() {
  local dir version
  local platform
  local node_arch

  case "$(uname -s)" in
    Darwin) platform="darwin" ;;
    Linux) platform="linux" ;;
    *) platform="" ;;
  esac

  case "$(uname -m)" in
    x86_64|amd64) node_arch="x64" ;;
    arm64|aarch64) node_arch="arm64" ;;
    *) node_arch="" ;;
  esac

  # Prefer a portable (statically-linked) Node over whatever's already on
  # PATH or Homebrew's install. Homebrew's Node is dynamically linked
  # against versioned shared libs (e.g. @rpath/libnode.*), which crashes
  # with a dyld error once copied into src-tauri/binaries/ as the Tauri
  # sidecar (see scripts/setup-sidecar.mjs's portability check). Discover
  # official unpacked Node distributions for this platform and architecture
  # before falling back to the caller's PATH.
  local local_node_pattern=""
  if [ -n "$platform" ] && [ -n "$node_arch" ]; then
    local_node_pattern="$HOME/.local/node-v*-${platform}-${node_arch}/bin"
  fi

  for dir in \
    $local_node_pattern \
    "$(command -v node >/dev/null 2>&1 && dirname "$(command -v node)" || true)" \
    /opt/homebrew/bin \
    /opt/homebrew/opt/node/bin \
    /usr/local/opt/node/bin \
    /usr/local/bin
  do
    [ -n "$dir" ] || continue
    [ -x "$dir/node" ] || continue
    version="$("$dir/node" -v 2>/dev/null | sed -E 's/^v([0-9]+\.[0-9]+\.[0-9]+).*$/\1/')"
    if [ -n "$version" ] && version_at_least "$version" "$required_version"; then
      echo "$dir"
      return 0
    fi
  done
  return 1
}

version_at_least() {
  local current required current_major current_minor current_patch
  local required_major required_minor required_patch
  current="$1"
  required="$2"

  IFS=. read -r current_major current_minor current_patch <<EOF
$current
EOF
  IFS=. read -r required_major required_minor required_patch <<EOF
$required
EOF

  [ -n "$current_major" ] && [ -n "$current_minor" ] && [ -n "$current_patch" ] || return 1
  [ "$current_major" -gt "$required_major" ] 2>/dev/null && return 0
  [ "$current_major" -lt "$required_major" ] 2>/dev/null && return 1
  [ "$current_minor" -gt "$required_minor" ] 2>/dev/null && return 0
  [ "$current_minor" -lt "$required_minor" ] 2>/dev/null && return 1
  [ "$current_patch" -ge "$required_patch" ] 2>/dev/null
}

if node_dir="$(resolve_node_dir)"; then
  export PATH="$node_dir:$PATH"
else
  echo "[tauri-dev-setup] Warning: no Node >= v${required_version} found on known paths; using PATH as-is." >&2
fi

echo "[tauri-dev-setup] Using node: $(command -v node) ($(node -v 2>/dev/null || echo unknown))"

bash "$SCRIPT_DIR/cleanup-tauri-dev.sh"
npm run desktop:setup
npm run tauri -- dev
