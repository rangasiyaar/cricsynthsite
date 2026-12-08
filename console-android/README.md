# CricSynthesis Console for Android

A Trusted Web Activity: the APK opens https://master.cricsynthesis.in/m/ (the console's phone app, `master/ui/m/`)
full screen in Chrome, with its own icon, splash and notifications. Nothing of the console is bundled, so the app
never needs an update when the console changes.

- Build: `.github/workflows/console-android.yml` (debug APK always; signed release APK with the fan app's signing
  secrets). Run it by hand with **release** ticked to publish `CricSynthesis-Console.apk` as a `console-v…` GitHub
  release (a pre-release, never marked latest, so the fan app's download page is unaffected).
- Full screen needs `/.well-known/assetlinks.json` on master.cricsynthesis.in with the signing key's SHA-256: the
  console Worker serves it from `TWA_SHA256`, which `deploy-master.yml` reads from the keystore secret. A debug build
  (different key) opens with an address bar.
- Alerts: the page's Web Push (`master/src/push.ts`), shown by Chrome under this app (DelegationService). The phone
  needs Chrome (or another browser that supports Trusted Web Activities).
