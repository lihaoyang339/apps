#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/Library/Android/sdk}}"
bt="$sdk/build-tools/${BUILD_TOOLS:-35.0.0}"
android="$sdk/platforms/android-35/android.jar"
[ -x "$bt/aapt2" ] && [ -r "$android" ] || { echo "Set ANDROID_SDK_ROOT to an SDK with platform 35 and build-tools 35.0.0."; exit 1; }
mkdir -p build/{dex,classes}
rm -f build/{compiled.zip,resources.apk,classes.jar,aligned.apk,RearTools-0.4.2.apk,RearTools-0.4.2.apk.idsig}
"$bt/aapt2" compile --dir app/res -o build/compiled.zip
"$bt/aapt2" link -I "$android" --manifest app/AndroidManifest.xml -A app/assets -o build/resources.apk build/compiled.zip
javac -encoding UTF-8 --release 11 -classpath "$android" -d build/classes app/src/studio/reartools/*.java
jar --create --file build/classes.jar -C build/classes .
"$bt/d8" --min-api 31 --lib "$android" --output build/dex build/classes.jar
(cd build/dex && zip -q -0 -X ../resources.apk classes.dex)
"$bt/zipalign" -f 4 build/resources.apk build/aligned.apk
key="${REARTOOLS_KEY:-build/local-test.p12}"
export RT_PASS="${RT_PASS:-android}"
if [ ! -f "$key" ]; then
  ( umask 077
    keytool -genkeypair -keystore "$key" -storetype PKCS12 -storepass:env RT_PASS -keypass:env RT_PASS -alias rear -keyalg RSA -keysize 3072 -validity 3650 -dname "CN=RearTools Local Test"
  )
fi
"$bt/apksigner" sign --ks "$key" --ks-key-alias rear --ks-pass env:RT_PASS --v4-signing-enabled false --out build/RearTools-0.4.2.apk build/aligned.apk
"$bt/apksigner" verify --verbose build/RearTools-0.4.2.apk
"$bt/zipalign" -c 4 build/RearTools-0.4.2.apk
"$bt/aapt2" dump badging build/RearTools-0.4.2.apk | sed -n "1,20p"
