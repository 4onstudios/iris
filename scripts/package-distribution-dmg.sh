#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MACOS_DIR="$ROOT_DIR/src-tauri/target/release/bundle/macos"
DMG_DIR="$ROOT_DIR/src-tauri/target/release/bundle/dmg"
APP_PATH="$MACOS_DIR/Airis.app"
LAUNCHER_PATH="$MACOS_DIR/Start Airis.command"

if [[ ! -d "$APP_PATH" ]]; then
  echo "Built app not found at: $APP_PATH" >&2
  echo "Run: make build-desktop" >&2
  exit 1
fi

if [[ ! -f "$LAUNCHER_PATH" ]]; then
  echo "Launcher not found at: $LAUNCHER_PATH" >&2
  echo "Run: npm run desktop:prepare-distribution" >&2
  exit 1
fi

mkdir -p "$DMG_DIR"

DMG_PATH="$(find "$DMG_DIR" -maxdepth 1 -type f -name '*.dmg' | head -n 1 || true)"
if [[ -z "$DMG_PATH" ]]; then
  ARCH="$(uname -m)"
  case "$ARCH" in
    arm64) ARCH_SUFFIX="aarch64" ;;
    x86_64) ARCH_SUFFIX="x64" ;;
    *) ARCH_SUFFIX="$ARCH" ;;
  esac
  DMG_PATH="$DMG_DIR/Airis_0.1.0_${ARCH_SUFFIX}.dmg"
fi

if [[ -d /Volumes/Airis ]]; then
  hdiutil detach /Volumes/Airis >/dev/null 2>&1 || true
fi

rm -f "$DMG_PATH"

hdiutil create \
  -volname "Airis" \
  -srcfolder "$MACOS_DIR" \
  -ov \
  -format UDZO \
  "$DMG_PATH"

echo "Packaged DMG with launcher included:"
echo "  $DMG_PATH"
