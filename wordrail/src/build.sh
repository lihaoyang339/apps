#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
ROOT=$PWD
sdk="${ANDROID_HOME:?Set ANDROID_HOME}"
bt="$sdk/build-tools/35.0.0"
jar="$sdk/platforms/android-35/android.jar"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p build "$work/classes" "$work/dex"
cd "$work"
"$bt/aapt2" compile --dir "$ROOT/res" -o resources.zip
"$bt/aapt2" link -I "$jar" --manifest "$ROOT/AndroidManifest.xml" -A "$ROOT/assets" -o base.apk resources.zip
javac --release 11 -encoding UTF-8 -cp "$jar" -d classes "$ROOT/RailActivity.java" "$ROOT/AccentTiming.java"
"$bt/d8" --lib "$jar" --min-api 26 --release --output dex classes/app/wordrail/vocabulary/*.class
(cd dex && zip -q -0 -X ../base.apk classes.dex)
"$bt/zipalign" -f -P 16 4 base.apk aligned.apk
export SIGN_PASS="$(openssl rand -hex 20)"
keytool -genkeypair -keystore preview.p12 -storepass:env SIGN_PASS -alias preview -dname 'CN=WordRail Public Preview' -keyalg RSA -keysize 2048 -validity 3650
"$bt/apksigner" sign --ks preview.p12 --ks-pass env:SIGN_PASS --out "$ROOT/build/WordRail.apk" aligned.apk
"$bt/apksigner" verify "$ROOT/build/WordRail.apk"
