#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/字符影院.app"
mkdir -p "$app/Contents/MacOS"
cp -X Info.plist "$app/Contents/"
ditto --norsrc --noextattr --noacl Resources "$app/Contents/Resources"
clang -arch arm64 -arch x86_64 -mmacosx-version-min=11.0 -O2 launcher.c -o "$app/Contents/MacOS/launcher"
codesign --force --sign - "$app"
codesign --verify --strict --deep --all-architectures "$app"
mkdir -p build
ditto -c -k --norsrc --noextattr --noacl --keepParent "$app" build/ascii-cinema-2.8.0-macos-universal.zip
