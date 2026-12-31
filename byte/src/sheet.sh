#!/bin/bash
set -euo pipefail
mkdir -p build
clang++ -std=c++20 -O2 Tests/Sheet.cpp -o build/sheet
build/sheet |ffmpeg -y -v error -f rawvideo -pix_fmt bgra -s 84x66 -i - -vf 'tile=4x5,scale=1344:1320:flags=neighbor' -frames:v 1 build/sheet.png
