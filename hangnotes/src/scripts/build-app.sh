#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export CLANG_MODULE_CACHE_PATH="$PWD/.build/ClangCache"
export SWIFTPM_MODULECACHE_OVERRIDE="$PWD/.build/SwiftPMCache"
if ! xcode-select -p | grep -q '/Xcode' && xcrun --sdk macosx26.5 --show-sdk-path >/dev/null 2>&1; then
    export SDKROOT="$(xcrun --sdk macosx26.5 --show-sdk-path)"
fi
swift build --disable-sandbox --manifest-cache local --build-system native --arch "${MAC_ARCH:-$(uname -m)}" -c release
bin="$(swift build --disable-sandbox --manifest-cache local --build-system native --arch "${MAC_ARCH:-$(uname -m)}" -c release --show-bin-path)/HangNotes"
app="$PWD/.build/HangNotes.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
install -m 755 "$bin" "$app/Contents/MacOS/HangNotes"
cp -X Resources/Info.plist "$app/Contents/Info.plist"
cp -X Resources/LineMark.svg "$app/Contents/Resources/"
if [ -f Resources/AppIcon.icns ]; then cp -X Resources/AppIcon.icns "$app/Contents/Resources/"; fi
cp -X Resources/PrivacyInfo.xcprivacy "$app/Contents/Resources/"
for lang in en zh-Hans; do
    mkdir -p "$app/Contents/Resources/$lang.lproj"
    cp -X "Resources/$lang.lproj/InfoPlist.strings" "$app/Contents/Resources/$lang.lproj/"
done
xattr -cr "$app"
codesign --force --sign - "$app"
codesign --verify --strict --verbose=2 "$app"
printf '%s\n' "$app"
