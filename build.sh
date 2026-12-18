#!/bin/sh
# Needs: aapt, dalvik-exchange, zipalign, apksigner, zip, unzip, JDK, android-23 platform jar
set -e
JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
rm -rf out && mkdir -p out/classes
javac -nowarn --release 8 -cp "$JAR" -d out/classes src/app/looproom/Main.java
dalvik-exchange --dex --output=out/classes.dex out/classes
aapt package -f -M AndroidManifest.xml -0 "" -S res -A assets -I "$JAR" --min-sdk-version 26 --target-sdk-version 34 --version-code 62 --version-name 1.0.0.0-rc62 -F out/u.apk
(cd out && aapt add -0 '' u.apk classes.dex >/dev/null)
# Repack so that no entry is compressed
(mkdir out/x && cd out/x && unzip -q ../u.apk && zip -0 -q -X -r ../s.apk .)
zipalign -f 4 out/s.apk out/a.apk
KEYSTORE=${LOOPROOM_KEYSTORE:-looproom-release.keystore}
: "${LOOPROOM_KEYSTORE_PASSWORD:?Set LOOPROOM_KEYSTORE_PASSWORD in your environment}"
: "${LOOPROOM_KEY_PASSWORD:?Set LOOPROOM_KEY_PASSWORD in your environment}"
KEY_ALIAS=${LOOPROOM_KEY_ALIAS:-k}
apksigner sign --ks "$KEYSTORE" --ks-pass env:LOOPROOM_KEYSTORE_PASSWORD --ks-key-alias "$KEY_ALIAS" --key-pass env:LOOPROOM_KEY_PASSWORD --v1-signing-enabled false --v4-signing-enabled false --out Looproom.apk out/a.apk
apksigner verify Looproom.apk
