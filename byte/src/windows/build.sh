#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
ZIG="${ZIG:-zig}"
mkdir -p build
if [ -n "${RC:-}" ]; then
  "$RC" /fo build/Byte.res Byte.rc
else
  "$ZIG" rc /fo build/Byte.res Byte.rc
fi
"$ZIG" c++ -target x86_64-windows-gnu -std=c++20 -O2 -s -Wl,--subsystem,windows -DUNICODE -D_UNICODE \
  -DNOMINMAX Byte.cpp build/Byte.res -luser32 -lgdi32 -lshell32 -ldwmapi -o build/Byte.exe
