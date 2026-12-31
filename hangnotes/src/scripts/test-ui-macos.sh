#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
if ! xcode-select -p | grep -q '/Xcode' && xcrun --sdk macosx26.5 --show-sdk-path >/dev/null 2>&1; then
    export SDKROOT="$(xcrun --sdk macosx26.5 --show-sdk-path)"
fi
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
app="$scratch/UITest.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$root/.build/UI/isolated"
cp Resources/Info.plist "$app/Contents/Info.plist"
cp Resources/LineMark.svg "$app/Contents/Resources/"
cp Resources/AppIcon.icns "$app/Contents/Resources/"
plutil -replace CFBundleExecutable -string UITest "$app/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string com.jack.hangnotes.uitest "$app/Contents/Info.plist"
plutil -insert HangNotesHeadless -bool true "$app/Contents/Info.plist"
sources=()
for f in Sources/HangNotes/*.swift; do
    [[ "$f" == */App.swift ]] || sources+=("$f")
done
swiftc -parse-as-library -j 4 -module-name UITest "${sources[@]}" Tests/HangNotesTests/Interaction.swift -o "$app/Contents/MacOS/UITest"
codesign --force --sign - "$app"
cd "$root/.build/UI"
"$app/Contents/MacOS/UITest"
