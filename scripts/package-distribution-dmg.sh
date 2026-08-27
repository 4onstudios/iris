#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MACOS_DIR="$ROOT_DIR/src-tauri/target/release/bundle/macos"
DMG_DIR="$ROOT_DIR/src-tauri/target/release/bundle/dmg"
LAUNCHER_PATH="$MACOS_DIR/Start Airis.command"

APP_PATH="$(find "$MACOS_DIR" -maxdepth 1 -type d -name '*.app' | head -n 1 || true)"
APP_NAME="$(basename "$APP_PATH")"
APP_BASE_NAME="${APP_NAME%.app}"

if [[ -z "$APP_PATH" || ! -d "$APP_PATH" ]]; then
  echo "Built app not found in: $MACOS_DIR" >&2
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
  APP_VERSION="$(cat "$ROOT_DIR/VERSION" 2>/dev/null || echo "0.1.0")"
  DMG_PATH="$DMG_DIR/${APP_BASE_NAME}_${APP_VERSION}_${ARCH_SUFFIX}.dmg"
fi

if [[ -d "/Volumes/$APP_BASE_NAME" ]]; then
  hdiutil detach "/Volumes/$APP_BASE_NAME" >/dev/null 2>&1 || true
fi

rm -f "$DMG_PATH"

# Size the temporary source image explicitly. hdiutil's automatic size
# estimate can be too tight for the app bundle plus filesystem overhead
# and the launcher, causing "no space left" failures during copy.
APP_SIZE_KB="$(du -sk "$MACOS_DIR" | awk '{print $1}')"
DMG_SIZE_MB="$(( (APP_SIZE_KB / 1024) * 2 + 128 ))"

hdiutil create \
  -volname "$APP_BASE_NAME" \
  -srcfolder "$MACOS_DIR" \
  -size "${DMG_SIZE_MB}m" \
  -ov \
  -format UDZO \
  "$DMG_PATH"

echo "Packaged DMG with launcher included:"
echo "  $DMG_PATH"
