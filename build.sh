#!/bin/sh
# Needs: aapt, dalvik-exchange, zipalign, apksigner, zip, unzip, JDK, android-23 platform jar
set -e
JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
VERSION_NAME=$(awk -F': ' '$1 == "> **Project version**" { print $2; exit }' README.md)
VERSION_CODE=${VERSION_NAME##*-rc}
case "$VERSION_CODE" in ''|*[!0-9]*) echo "README.md must define a project version ending in -rc<number>" >&2; exit 1;; esac
rm -rf out && mkdir -p out/classes
javac -nowarn --release 8 -cp "$JAR" -d out/classes src/com/mrgemstar/daw/Main.java
dalvik-exchange --dex --output=out/classes.dex out/classes
aapt package -f -M AndroidManifest.xml -0 "" -S res -A assets -I "$JAR" --min-sdk-version 26 --target-sdk-version 34 --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" -F out/u.apk
(cd out && aapt add -0 '' u.apk classes.dex >/dev/null)
# Repack so that no entry is compressed
(mkdir out/x && cd out/x && unzip -q ../u.apk && zip -0 -q -X -r ../s.apk .)
zipalign -f 4 out/s.apk out/a.apk
KEYSTORE=${GEMDAW_KEYSTORE:-GemDAW-release.keystore}
: "${GEMDAW_KEYSTORE_PASSWORD:?Set GEMDAW_KEYSTORE_PASSWORD in your environment}"
: "${GEMDAW_KEY_PASSWORD:?Set GEMDAW_KEY_PASSWORD in your environment}"
KEY_ALIAS=${GEMDAW_KEY_ALIAS:-k}
apksigner sign --ks "$KEYSTORE" --ks-pass env:GEMDAW_KEYSTORE_PASSWORD --ks-key-alias "$KEY_ALIAS" --key-pass env:GEMDAW_KEY_PASSWORD --v1-signing-enabled false --v4-signing-enabled false --out GemDAW.apk out/a.apk
apksigner verify GemDAW.apk
