#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
out="${1:-build/Preview}"
mkdir -p build "$out"
clang++ -std=c++20 -O2 Tests/Preview.cpp -o build/preview
build/preview interactions | ffmpeg -nostdin -v error -y -f rawvideo -pix_fmt bgra -r 60 -s 320x152 -i - -vf "scale=1280:608:flags=neighbor,format=yuv420p" -an -c:v libx264 -preset fast -crf 13 -movflags +faststart "$out/Byte-Interactions.mp4"
