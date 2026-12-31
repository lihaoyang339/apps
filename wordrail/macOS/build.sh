#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
assets=../src/assets
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/WordRail.app"
res="$app/Contents/Resources"
web="$res/Study"
mkdir -p "$app/Contents/MacOS" "$web/score" "$stage/WordRail.iconset" .build
cp -X Info.plist "$app/Contents/"
cp -X "$assets"/{scene*.webp,bed*.mp3,ui*.wav,ECDICT-license.txt,icon.png} "$web/"
cp -X "$assets"/score/*.mp3 "$web/score/"
cp -X desktop.js "$web/"
sed -e '/rel="manifest"/d' -e 's@</body>@<script src="desktop.js"></script></body>@' "$assets/index.html" >"$web/index.html"
sed 's/localStorage\./window.railStore./g' "$assets/journey.js" >"$web/journey.js"
# AppKit owns the window size. Use the shared base styles and desktop layout only.
awk '/^@media\(max-width:900px\)/ {exit} {print}' "$assets/journey.css" >"$web/journey.css"
cat desktop.css >>"$web/journey.css"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$assets/icon.png" --out "$stage/WordRail.iconset/icon_${size}x${size}.png" >/dev/null
  if [ "$size" -lt 512 ]; then
    sips -z "$((size*2))" "$((size*2))" "$assets/icon.png" --out "$stage/WordRail.iconset/icon_${size}x${size}@2x.png" >/dev/null
  fi
done
iconutil -c icns "$stage/WordRail.iconset" -o "$res/WordRail.icns"
clang -arch arm64 -arch x86_64 -mmacosx-version-min=13.0 -fobjc-arc -O2 -Wall -Wextra -framework Cocoa -framework WebKit main.m -o "$app/Contents/MacOS/WordRail"
codesign --force --sign - "$app"
codesign --verify --strict --deep --all-architectures "$app"
for cpu in arm64 x86_64; do lipo -archs "$app/Contents/MacOS/WordRail" | grep -qw "$cpu"; done
ditto -c -k --norsrc --noextattr --noacl --keepParent "$app" .build/wordrail-5.15.0-macos-universal.zip
