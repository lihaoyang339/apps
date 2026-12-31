#!/bin/bash
set -eu
clang++ -arch "${MAC_ARCH:-$(uname -m)}" -std=c++20 -O2 -fobjc-arc -fblocks -mmacosx-version-min=14.0 "$@" -framework AppKit -framework Metal -framework MetalKit -framework QuartzCore -framework ApplicationServices -framework AVFoundation -framework CoreVideo -framework CoreMedia
