#!/usr/bin/env bash
#
# Copies the current system's Node.js binary into src-tauri/binaries/
# with the Tauri-required target-triple suffix.
#
# Usage:  ./scripts/setup-sidecar.sh
#
set -euo pipefail

# ── Detect platform ──────────────────────────────────────────────────
OS="$(uname -s)"
ARCH="$(uname -m)"
EXT=""

case "$OS" in
  Darwin)
    case "$ARCH" in
      x86_64)  TRIPLE="x86_64-apple-darwin" ;;
      arm64)   TRIPLE="aarch64-apple-darwin" ;;
      *)       echo "Unsupported macOS arch: $ARCH"; exit 1 ;;
    esac
    ;;
  Linux)
    case "$ARCH" in
      x86_64)  TRIPLE="x86_64-unknown-linux-gnu" ;;
      aarch64) TRIPLE="aarch64-unknown-linux-gnu" ;;
      *)       echo "Unsupported Linux arch: $ARCH"; exit 1 ;;
    esac
    ;;
  MINGW*|MSYS*|CYGWIN*)
    TRIPLE="x86_64-pc-windows-msvc"
    EXT=".exe"
    ;;
  *)
    echo "Unsupported OS: $OS"; exit 1
    ;;
esac

# ── Resolve node binary ─────────────────────────────────────────────
NODE_PATH="$(which node)"
if [[ -z "$NODE_PATH" ]]; then
  echo "❌  node not found in PATH"
  exit 1
fi

# ── Copy to sidecar location ────────────────────────────────────────
BINDIR="src-tauri/binaries"
mkdir -p "$BINDIR"

DEST="${BINDIR}/node-${TRIPLE}${EXT}"

echo "Copying node binary for Tauri sidecar…"
echo "  From: $NODE_PATH"
echo "  To:   $DEST"

# Remove existing binary first (may be read-only)
rm -f "$DEST"
cp "$NODE_PATH" "$DEST"
chmod +x "$DEST"

echo ""
echo "✅  Sidecar ready: $DEST"
echo "    Target triple: $TRIPLE"
