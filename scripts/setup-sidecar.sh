#!/usr/bin/env bash
#
# Copies the current system's Node.js binary into src-tauri/binaries/
# with the Tauri-required target-triple suffix.
#
# Usage:  bash scripts/setup-sidecar.sh
#
set -euo pipefail

# Detect platform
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

# Resolve node binary
NODE_PATH="$(command -v node || true)"
if [[ -z "$NODE_PATH" ]]; then
  echo "Error: node not found in PATH"
  exit 1
fi

# Copy to sidecar location
BINDIR="src-tauri/binaries"
mkdir -p "$BINDIR"

DEST="${BINDIR}/node-${TRIPLE}${EXT}"

echo "Copying node binary for Tauri sidecar..."
echo "  From: $NODE_PATH"
echo "  To:   $DEST"

# Remove existing binary first (may be read-only)
rm -f "$DEST"
cp "$NODE_PATH" "$DEST"
chmod +x "$DEST"

# Verify the copied binary is portable (statically linked), not a Homebrew/
# package-manager build that depends on shared libs living outside this
# binary's directory (e.g. @rpath/libnode.<abi>.dylib on macOS). Such builds
# crash with a dyld/dlopen error once copied elsewhere, since Tauri bundles
# and runs this binary standalone.
case "$OS" in
  Darwin)
    if otool -L "$DEST" | tail -n +2 | grep -qE '@rpath/libnode|/opt/homebrew/|/usr/local/(Cellar|opt)/'; then
      echo ""
      echo "Error: '$NODE_PATH' is a Homebrew (or similarly shared-lib-linked) Node build."
      echo "It depends on shared libraries outside the sidecar binary and will crash"
      echo "with a 'Library not loaded' dyld error once bundled by Tauri."
      echo ""
      echo "Install a portable, statically-linked Node.js from nodejs.org instead"
      echo "(e.g. via nvm, or downloading the official binary to ~/.local), put it"
      echo "first on PATH, and re-run this script."
      rm -f "$DEST"
      exit 1
    fi
    ;;
  Linux)
    if ldd "$DEST" 2>/dev/null | grep -qE 'libnode\.|not found'; then
      echo ""
      echo "Error: '$NODE_PATH' depends on a shared libnode or has unresolved shared"
      echo "libraries. It will fail once bundled standalone by Tauri."
      echo ""
      echo "Install a portable, statically-linked Node.js from nodejs.org instead,"
      echo "put it first on PATH, and re-run this script."
      rm -f "$DEST"
      exit 1
    fi
    ;;
esac

echo ""
echo "Sidecar ready: $DEST"
echo "Target triple: $TRIPLE"
