#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! xcode-select -p | grep -q '/Xcode' && xcrun --sdk macosx26.5 --show-sdk-path >/dev/null 2>&1; then
    export SDKROOT="$(xcrun --sdk macosx26.5 --show-sdk-path)"
fi
mkdir -p .build
sources=()
for file in Sources/HangNotes/*.swift; do
    if [[ "$file" != */App.swift ]]; then sources+=("$file"); fi
done
binary="$PWD/.build/HangNotesChecks"
if [[ "$*" == "--sandbox" ]]; then
    scratch="$(mktemp -d)"
    trap 'rm -rf "$scratch"' EXIT
    app="$scratch/HangNotesChecks.app"
    mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
    cp Resources/Info.plist "$app/Contents/Info.plist"
    cp Resources/LineMark.svg "$app/Contents/Resources/"
    plutil -replace CFBundleIdentifier -string com.jack.hangnotes.storechecks "$app/Contents/Info.plist"
    plutil -replace CFBundleExecutable -string HangNotesChecks "$app/Contents/Info.plist"
    binary="$app/Contents/MacOS/HangNotesChecks"
fi
swiftc -parse-as-library -j 4 -module-name HangNotesChecks "${sources[@]}" Tests/HangNotesTests/Tasks.swift -o "$binary"
if [[ "$*" == "--sandbox" ]]; then
    codesign --force --sign - --entitlements Resources/Store.entitlements --options runtime "$app"
    codesign --verify --strict "$app"
fi
"$binary" "$@"
