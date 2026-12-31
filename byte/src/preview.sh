#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
out="${1:-build/Preview}"
mkdir -p build/Byte.iconset "$out"
clang++ -std=c++20 -O2 Tests/Preview.cpp -o build/preview
render=(ffmpeg -nostdin -v error -y -f rawvideo -pix_fmt bgra -r 60)
build/preview still | "${render[@]}" -s 320x152 -i - -vf 'scale=1280:608:flags=neighbor' -frames:v 1 "$out/Byte-Pixel.png"
build/preview status | "${render[@]}" -s 40x36 -i - -frames:v 1 Status.png
build/preview icon | "${render[@]}" -s 64x64 -i - -frames:v 1 build/icon.png
for size in 16 32 128 256 512;do
    for d in 1 2;do
        suffix="";if [ "$d" = 2 ];then suffix="@2x";fi
        ffmpeg -nostdin -v error -y -i build/icon.png -vf "scale=$((size*d)):$((size*d)):flags=neighbor" -frames:v 1 "build/Byte.iconset/icon_${size}x${size}${suffix}.png"
    done
done
iconutil -c icns build/Byte.iconset -o Byte.icns
build/preview | "${render[@]}" -s 320x152 -i - -vf "scale=1280:608:flags=neighbor,format=yuv420p" -an -c:v libx264 -preset fast -crf 13 -movflags +faststart "$out/Byte-Pixel.mp4"
