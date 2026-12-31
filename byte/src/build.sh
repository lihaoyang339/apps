#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build
stage=$(mktemp -d "${TMPDIR:-/tmp}/BytePixel.XXXXXXXX")
app="$stage/Byte.app"
mkdir -p "$app/Contents"/{MacOS,Resources}
cp -X Info.plist "$app/Contents/"
cp -X Status.png Byte.icns "$app/Contents/Resources/"
./compile.sh -Wall -Wextra Source/Byte.mm -o "$app/Contents/MacOS/Byte"
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
if test -d build/Byte.app;then mv build/Byte.app "$stage/Previous.app";fi
mv "$app" build/Byte.app
if test -d "$stage/Previous.app";then /usr/bin/trash "$stage/Previous.app";fi
rmdir "$stage"
codesign --verify build/Byte.app
