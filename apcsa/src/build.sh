#!/bin/bash
set -eu
cd "$(dirname "$0")"
APP=build/APCSA.app
mkdir -p "$APP/Contents/MacOS"
cp -X Info.plist "$APP/Contents/"
swiftc -O main.swift -o "$APP/Contents/MacOS/APCSAReview"
xattr -cr "$APP"
codesign --force --sign - "$APP"
