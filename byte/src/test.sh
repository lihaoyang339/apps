#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build
clang++ -std=c++20 -O2 Tests/Soak.cpp -o build/soak
build/soak
clang++ -std=c++20 -O2 Tests/Interactions.cpp -o build/interactions
build/interactions
clang++ -std=c++20 -O2 Tests/Gravity.cpp -o build/gravity
build/gravity
clang++ -std=c++20 -O1 -fsanitize=address,undefined Tests/Bounds.cpp -o build/bounds
build/bounds
./compile.sh Tests/Routes.mm -o build/routes
build/routes
./compile.sh Tests/Windows.mm -o build/windows
build/windows
build/Byte.app/Contents/MacOS/Byte --smoke
