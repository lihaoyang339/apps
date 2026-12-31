#!/bin/bash
# 只编译，产物在 build/青柠词典.app（install.sh 会调用它）
set -euo pipefail
cd "$(dirname "$0")"

ARCH="${MAC_ARCH:-$(uname -m)}"                    # arm64 或 x86_64
TARGET="$ARCH-apple-macos13.0"
OUT="build"
APP="$OUT/青柠词典.app"
AGENT="$APP/Contents/Helpers/青柠词典助手.app"

export CLANG_MODULE_CACHE_PATH="$PWD/.modules"
rm -rf "$OUT"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$AGENT/Contents/MacOS"

echo "  · 编译 青柠词典助手（快捷键 + 取词，常驻后台）"
swiftc -O -parse-as-library -target "$TARGET" \
  Shared/Shared.swift Agent/Agent.swift Agent/KeyCapture.swift \
  -o "$AGENT/Contents/MacOS/青柠词典助手"

echo "  · 编译 青柠词典（菜单栏 + 浮窗）"
swiftc -O -parse-as-library -target "$TARGET" \
  Shared/Shared.swift App/AppMain.swift App/PanelController.swift App/Local.swift App/AIClient.swift App/AnswerStyle.swift \
  -o "$APP/Contents/MacOS/青柠词典"

cp Agent/Info.plist "$AGENT/Contents/Info.plist"
cp App/Info.plist "$APP/Contents/Info.plist"
cp -RX App/web "$APP/Contents/Resources/web"

# 本地签名（ad-hoc）：先签里面的 Agent，再签外面的 App
xattr -cr "$APP"
codesign --force --sign - "$AGENT"
xattr -dr com.apple.FinderInfo "$APP" 2>/dev/null || true
stage=$(mktemp -d)
cp -RX "$APP" "$stage/青柠词典.app"
codesign --force --sign - "$stage/青柠词典.app"
codesign --verify --deep --strict "$stage/青柠词典.app"
rm -rf "$APP"
mv "$stage/青柠词典.app" "$APP"
rmdir "$stage"

echo "  · 编译完成：$APP"
