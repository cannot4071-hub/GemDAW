#!/bin/sh
# Needs: aapt, dalvik-exchange, zipalign, apksigner, zip, unzip, JDK, android-23 platform jar
set -e
JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
rm -rf out && mkdir -p out/classes
javac -nowarn --release 8 -cp "$JAR" -d out/classes src/app/looproom/Main.java
dalvik-exchange --dex --output=out/classes.dex out/classes
aapt package -f -M AndroidManifest.xml -0 "" -S res -A assets -I "$JAR" --min-sdk-version 26 --target-sdk-version 34 --version-code 60 --version-name 1.0.0.0-rc60 -F out/u.apk
(cd out && aapt add -0 '' u.apk classes.dex >/dev/null)
# Repack so that no entry is compressed
(mkdir out/x && cd out/x && unzip -q ../u.apk && zip -0 -q -X -r ../s.apk .)
zipalign -f 4 out/s.apk out/a.apk
[ -f looproom.keystore ] || keytool -genkeypair -keystore looproom.keystore -storepass looproom -keypass looproom -alias k -keyalg RSA -keysize 2048 -validity 10000 -dname CN=Looproom
apksigner sign --ks looproom.keystore --ks-pass pass:looproom --v1-signing-enabled false --v4-signing-enabled false --out Looproom.apk out/a.apk
apksigner verify Looproom.apk
