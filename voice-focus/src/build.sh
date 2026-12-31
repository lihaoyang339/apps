#!/bin/zsh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
APP="$ROOT/build/AutoVoiceFocus.app"
export CLANG_MODULE_CACHE_PATH="${CLANG_MODULE_CACHE_PATH:-/private/tmp/auto_voice_focus_clang_cache}"
export SWIFT_MODULECACHE_PATH="${SWIFT_MODULECACHE_PATH:-/private/tmp/auto_voice_focus_swift_cache}"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"
cp "$ROOT/Info.plist" "$APP/Contents/Info.plist"

xcrun swiftc \
  -O \
  -framework AppKit \
  -framework ApplicationServices \
  "$ROOT/Sources/main.swift" \
  -o "$APP/Contents/MacOS/AutoVoiceFocus"

codesign --force --deep --sign - "$APP"
plutil -lint "$APP/Contents/Info.plist"
codesign --verify --deep --strict --verbose=2 "$APP"

echo "$APP"
