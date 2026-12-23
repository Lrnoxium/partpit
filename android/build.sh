#!/bin/bash
# Android paketi: Go çekirdeği (arm64) + Java kabuk -> cikti/Partpit.apk
# Gerekenler (Debian/Ubuntu): aapt dalvik-exchange zipalign apksigner libandroid-23-java openjdk
set -euo pipefail
cd "$(dirname "$0")"
JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
# İmza anahtarı depoda durmaz. ANAHTAR=/yol/anahtar.p12 ile kendi anahtarını ver (parolası yanındaki parola.txt).
# Verilmezse yerel bir anahtar üretilir; onunla imzalanan APK, yayımlanan sürümün üstüne kurulamaz.
KEY=${ANAHTAR:-$PWD/anahtar/yerel.p12}
if [ ! -f "$KEY" ]; then
  [ -z "${ANAHTAR:-}" ] || { echo "Anahtar bulunamadı: $KEY" >&2; exit 1; }
  mkdir -p anahtar; (umask 077; head -c 24 /dev/urandom | base64 | tr -d '/+=\n' > anahtar/parola.txt)
  keytool -genkeypair -keystore "$KEY" -storetype PKCS12 -storepass "$(cat anahtar/parola.txt)" -alias yerel -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Partpit yerel"
fi
PASS=$(cat "$(dirname "$KEY")/parola.txt")
B=build; rm -rf $B; mkdir -p $B/{gen,cls,stub,apk/lib/arm64-v8a} ../cikti

(cd .. && CGO_ENABLED=0 GOOS=android GOARCH=arm64 go build -trimpath -ldflags '-s -w' -o android/$B/apk/lib/arm64-v8a/libpartpit.so .)

aapt package -f -m -J $B/gen -M AndroidManifest.xml -S res -I "$JAR" -F $B/res.apk
javac -nowarn -Xlint:-options -source 8 -target 8 -encoding UTF-8 -bootclasspath "$JAR" -d $B/stub $(find stub -name '*.java') 2>&1 | grep -v '^Picked up' || true
javac -nowarn -Xlint:-options -Xlint:-deprecation -source 8 -target 8 -encoding UTF-8 -bootclasspath "$JAR" -cp $B/stub -d $B/cls $(find src $B/gen -name '*.java') 2>&1 | grep -v '^Picked up' || true
test -f $B/cls/com/atolyem/app/MainActivity.class
dalvik-exchange --dex --min-sdk-version=26 --output=$B/apk/classes.dex $B/cls 2>&1 | grep -v '^Picked up' || true
test -f $B/apk/classes.dex

cp $B/res.apk $B/full.apk
(cd $B/apk && zip -q -X -9 ../full.apk classes.dex lib/arm64-v8a/libpartpit.so)
zipalign -f -p 4 $B/full.apk $B/aligned.apk
apksigner sign --ks "$KEY" --ks-type PKCS12 --ks-pass "pass:$PASS" --min-sdk-version 26 --out ../cikti/Partpit.apk $B/aligned.apk 2>&1 | grep -v '^Picked up' || true
rm -f ../cikti/Partpit.apk.idsig
ls -la ../cikti/Partpit.apk
