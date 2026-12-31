#!/bin/bash
set -eu
cd "$(dirname "$0")"
APP="build/AirPoint.app"
mkdir -p "$APP/Contents/MacOS"
cp -X Info.plist "$APP/Contents/Info.plist"
swiftc -swift-version 5 -O -target "${MAC_ARCH:-$(uname -m)}-apple-macos14.0" Core/*.swift App/*.swift -o "$APP/Contents/MacOS/AirPoint"
xattr -cr "$APP"
codesign --force --sign - "$APP"
