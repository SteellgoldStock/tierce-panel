#!/usr/bin/env bash
# Construit l'APK du panneau Tiercé sans Gradle, avec les outils du SDK Android.
# Requis : JDK 17+, ANDROID_HOME avec build-tools/34.0.0 et platforms/android-35.
# Usage : ANDROID_HOME=~/Android/Sdk android/build.sh
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(dirname "$HERE")"
EXTENSION="$ROOT/tierce-extension"

: "${ANDROID_HOME:?ANDROID_HOME manquant}"
BUILD_TOOLS="${BUILD_TOOLS:-$ANDROID_HOME/build-tools/34.0.0}"
ANDROID_JAR="${ANDROID_JAR:-$ANDROID_HOME/platforms/android-35/android.jar}"
MIN_SDK=24
TARGET_SDK=35
OUT="$HERE/build/tierce.apk"

for tool in aapt2 d8 zipalign apksigner; do
  [ -x "$BUILD_TOOLS/$tool" ] || { echo "outil manquant : $BUILD_TOOLS/$tool" >&2; exit 1; }
done
[ -f "$ANDROID_JAR" ] || { echo "android.jar manquant : $ANDROID_JAR" >&2; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Le panneau et son modèle sont repris tels quels depuis l'extension : une seule source.
mkdir -p "$WORK/assets"
for file in panel.html panel.css panel.js model.js; do
  cp "$EXTENSION/$file" "$WORK/assets/$file"
done

"$BUILD_TOOLS/aapt2" compile --dir "$HERE/res" -o "$WORK/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$WORK/base.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$HERE/AndroidManifest.xml" \
  -A "$WORK/assets" \
  --min-sdk-version "$MIN_SDK" \
  --target-sdk-version "$TARGET_SDK" \
  --version-code 2 --version-name 1.1 \
  "$WORK/res.zip"

mkdir -p "$WORK/classes"
find "$HERE/src" -name '*.java' -print0 | xargs -0 javac \
  --release 8 -encoding UTF-8 -Xlint:-options \
  -classpath "$ANDROID_JAR" -d "$WORK/classes"

"$BUILD_TOOLS/d8" --release --min-api "$MIN_SDK" --lib "$ANDROID_JAR" \
  --output "$WORK" $(find "$WORK/classes" -name '*.class')

(cd "$WORK" && zip -q "$WORK/base.apk" classes.dex)
"$BUILD_TOOLS/zipalign" -f 4 "$WORK/base.apk" "$WORK/aligned.apk"

# Clé de signature : keystore fourni par l'utilisateur, sinon clé locale au dépôt.
KEYSTORE="${KEYSTORE:-$HERE/.keystore/tierce.keystore}"
KEY_ALIAS="${KEY_ALIAS:-tierce}"
KEY_PASS="${KEY_PASS:-tierce}"
if [ ! -f "$KEYSTORE" ]; then
  mkdir -p "$(dirname "$KEYSTORE")"
  keytool -genkeypair -v -keystore "$KEYSTORE" -alias "$KEY_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KEY_PASS" -keypass "$KEY_PASS" \
    -dname "CN=Tierce, OU=Royaume, O=Royaume, L=Paris, C=FR" >/dev/null 2>&1
fi

mkdir -p "$(dirname "$OUT")"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$KEY_PASS" --key-pass "pass:$KEY_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true \
  --out "$OUT" "$WORK/aligned.apk"
"$BUILD_TOOLS/apksigner" verify --print-certs "$OUT" >/dev/null

echo "APK : $OUT"
