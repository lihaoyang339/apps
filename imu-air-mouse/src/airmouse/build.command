#!/bin/zsh
set -eu
cd "$(dirname "$0")"
temp_dir="$(mktemp -d)"
trap 'rm -rf "$temp_dir"' EXIT
app_dir="IMU Air Mouse.app"
staging="$temp_dir/$app_dir"
mkdir -p "$staging/Contents/MacOS"
cp -X Info.plist "$staging/Contents/"
xcrun swiftc -swift-version 5 -target "${MAC_ARCH:-$(uname -m)}-apple-macos13.0" \
  -module-cache-path "$temp_dir/module-cache" -O \
  Motion.swift ScreenAim.swift TargetOverlay.swift Snap.swift App.swift -o "$staging/Contents/MacOS/IMU Air Mouse"
codesign --force --sign - "$staging"
mkdir -p "$app_dir"
ditto "$staging" "$app_dir"
codesign --verify --strict "$app_dir"
