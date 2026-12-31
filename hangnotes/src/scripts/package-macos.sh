#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

bash scripts/build-app.sh
version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' Resources/Info.plist)"
binary=".build/HangNotes.app/Contents/MacOS/HangNotes"
architecture="$(lipo -archs "$binary")"
if [ "$architecture" != "arm64" ] && [ "$architecture" != "x86_64" ]; then
    echo "Unexpected architecture: $architecture" >&2
    exit 1
fi
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
app="$stage/HangNotes.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
# Copy only shipped program files. Preferences and user data live outside the app.
install -m 755 "$binary" "$app/Contents/MacOS/HangNotes"
cp Resources/Info.plist "$app/Contents/Info.plist"
cp Resources/LineMark.svg "$app/Contents/Resources/"
cp Resources/AppIcon.icns "$app/Contents/Resources/AppIcon.icns"
cp Resources/PrivacyInfo.xcprivacy "$app/Contents/Resources/"
for lang in en zh-Hans; do
    mkdir -p "$app/Contents/Resources/$lang.lproj"
    cp "Resources/$lang.lproj/InfoPlist.strings" "$app/Contents/Resources/$lang.lproj/"
done
codesign --force --sign - "$app"
codesign --verify --strict "$app"
mkdir -p dist
archive="HangNotes-$version-macos-$architecture.zip"
ditto -c -k --keepParent --norsrc "$app" "dist/$archive"
mkdir "$stage/check"
ditto -x -k "dist/$archive" "$stage/check"
codesign --verify --strict "$stage/check/HangNotes.app"
(
    cd dist
    shasum -a 256 "$archive" > "$archive.sha256"
    shasum -a 256 -c "$archive.sha256"
)
echo "$PWD/dist/$archive"
