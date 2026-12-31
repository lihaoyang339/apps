#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
version=43.4.0
arch="$(uname -m)"
archive="${ELECTRON_ZIP:-$(find "$HOME/Library/Caches/electron" -name "electron-v${version}-darwin-${arch}.zip" -print -quit 2>/dev/null || true)}"
if [[ -z "$archive" ]]; then
  folder="$(mktemp -d)"
  trap 'rm -rf "$folder"' EXIT
  archive="$folder/electron.zip"
  curl -fL "https://github.com/electron/electron/releases/download/v${version}/electron-v${version}-darwin-${arch}.zip" -o "$archive"
fi
target="release/Wrist Motion Studio.app"
mkdir -p release
work="$(mktemp -d)"
trap 'rm -rf "$work" "${folder:-}"' EXIT
ditto -x -k "$archive" "$work"
app="$work/Electron.app"
plist="$app/Contents/Info.plist"
pb=/usr/libexec/PlistBuddy
"$pb" -c 'Set CFBundleName Wrist Motion Studio' "$plist"
"$pb" -c 'Set CFBundleDisplayName Wrist Motion Studio' "$plist" || "$pb" -c 'Add CFBundleDisplayName string Wrist Motion Studio' "$plist"
"$pb" -c 'Set CFBundleIdentifier com.jack.wristmotionstudio' "$plist"
"$pb" -c 'Set NSBluetoothAlwaysUsageDescription Connect to your ESP32-C3 wrist motion sensor.' "$plist" \
  || "$pb" -c 'Add NSBluetoothAlwaysUsageDescription string Connect to your ESP32-C3 wrist motion sensor.' "$plist"
resources="$app/Contents/Resources"
cp assets/WristStudio.icns "$resources/"
"$pb" -c 'Set CFBundleIconFile WristStudio.icns' "$plist"
mkdir -p "$resources/app"
cp package.json "$resources/app/"
cp -R dist desktop "$resources/app/"
rm -f "$resources/default_app.asar"
codesign --force --deep --sign - "$app"
if [[ -e "$target" ]]; then mv "$target" "$work/Previous.app"; fi
mv "$app" "$target"
codesign --verify --deep --strict "$target"
printf 'Built %s\n' "$target"
