# APK Android du panneau Tiercé

Le panneau de l'extension dans une WebView, pour Android 7.0 (API 24) et plus.

Le build ne dépend ni de Gradle ni de bibliothèques tierces : il utilise directement les
outils du SDK Android (`aapt2`, `javac`, `d8`, `zipalign`, `apksigner`) et le JDK.

## Comment le panneau tourne dans l'app

`panel.html`, `panel.css`, `panel.js` et `model.js` sont repris tels quels depuis
`tierce-extension/` au moment du build et embarqués dans l'APK. La WebView charge le
panneau à l'adresse

```
https://royaume-games.camilledugas.me/.tierce/panel.html
```

et `shouldInterceptRequest` sert ces quatre fichiers depuis les assets de l'APK. Tout le
reste (données du site, feuilles de style, images des chevaux) part sur le réseau réel.

Le document a donc l'origine du site : les `fetch()` vers `/games/tierce` restent
same-origin, sans CORS ni serveur intermédiaire, et le modèle de pronostic n'est pas
modifié. Le site n'a pas de route `/.tierce/`, l'interception ne masque rien.

## Construire

Prérequis : JDK 17+ et un SDK Android avec `platforms/android-35` et
`build-tools/34.0.0`.

```bash
ANDROID_HOME=~/Android/Sdk android/build.sh
```

L'APK sort dans `android/build/tierce.apk`. Variables utiles : `BUILD_TOOLS`,
`ANDROID_JAR`, et pour la signature `KEYSTORE`, `KEY_ALIAS`, `KEY_PASS`. Sans keystore
fourni, le script en génère un dans `android/.keystore/` (ignoré par git) : c'est une
clé de test, pas une clé de publication.

Celui qui récupère l'APK l'installe avec « Installer une application inconnue » activé,
via `adb install android/build/tierce.apk` ou en ouvrant le fichier sur le téléphone.

## Structure

- `AndroidManifest.xml` : application `fr.royaume.tierce`, activité unique, permission Internet.
- `src/fr/royaume/tierce/MainActivity.java` : WebView, interception du panneau, page hors-ligne.
- `res/` : thème sombre `#0b1a10`, nom « Tiercé », icônes reprenant celles de l'extension.
- `build.sh` : compilation, assemblage, alignement et signature de l'APK.
