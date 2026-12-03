# Weave for Android

A Kotlin shell around the shared Weave UI, matching the approach used by the
macOS app. The APK contains the app files, so opening Weave never depends on
the hosted website being available. It connects directly to your WeeChat relay.

## Build and install

Requires JDK 17 or newer, Python 3, Android SDK Platform 36 and Build Tools
36.0.0. Install the SDK with Android Studio, then open this `android/` directory
as a project. Use Android Studio's SDK location in `local.properties`, or set
`ANDROID_HOME` to your SDK directory.

```sh
cd android
./gradlew assembleDebug
./gradlew installDebug       # with an emulator or USB-debugging device attached
```

The installable development APK is `app/build/outputs/apk/debug/app-debug.apk`.
It uses package `me.interdo.weave.debug`, so it can coexist with a release
installation. Both require Android 8.0 (API 26) or newer and an up-to-date
Android System WebView. Debug builds enable WebView inspection through
Chrome's `chrome://inspect`; release builds disable it.

Gradle's `prepareDebugWebAssets` / `prepareReleaseWebAssets` tasks build
JavaScript directly from `../src/`, copy the shared HTML and CSS into `build/`,
and add the Android bridge and stylesheet. No generated web files are tracked,
and neither build rewrites the browser sources. Rebuild and reinstall after
editing the web app. Uploads default to off, with no preselected upload host.

## Native integrations

- **Remembered passwords:** encrypted with AES-GCM using a non-exportable
  Android Keystore key. Only ciphertext is stored in private preferences.
  Existing plaintext connection passwords migrate through the shared
  `__weaveSecrets` hook. Backups and device transfers of app data are disabled;
  uninstalling the app removes its settings and remembered passwords.
- **Notifications:** enable them in Weave Settings and grant Android's
  notification permission. Mentions and private messages use a native channel;
  tapping a notification opens its buffer, including after relaunch and login.
- **Attachments:** Android's document picker supports the shared upload flow
  without broad storage permissions. Choose and configure an upload service in
  Settings first. Native HTTP handles Jirafeau and other upload requests, so
  their servers do not need CORS headers for the Android app. PrivateBin paste
  encryption stays in the shared UI; only ciphertext goes through native HTTP.
- **Networking:** OkHttp handles relay HTTP/WebSocket requests, uploads and
  pastes outside the WebView. Progress and cancellation return through the
  bridge. The browser/PWA and macOS shell keep their existing networking path.
- **Links and sharing:** links and downloads open in another app. Long-press a
  link for Open, Copy or Share. The bridge also implements text/link
  `navigator.share()`; sharing files through that API is not supported.
- **Back:** closes open Weave drawers, dialogs and menus first. With no overlay
  open, it returns to the launcher. Android handles closing the keyboard first.
- **System UI:** the viewport avoids system bars, cutouts and the keyboard;
  system bar icon colors follow Weave's light/dark theme.

Native hooks are exposed only to the bundled
`https://appassets.androidplatform.net` origin, and requests are accepted only
from the main frame. File/content access is disabled in the WebView, external
pages cannot load in it, and TLS errors are never bypassed. Native HTTP sends
no browser cookies. Redirects preserve TLS, strip Authorization when crossing
origins and reject uploads redirected to another origin. Upload bodies are
staged to private cache in 256 KiB chunks (up to 1 GiB per request), streamed to
the server and removed on completion/cancellation. Text API responses are
limited to 8 MiB. Requests and sockets are cancelled when the page reloads or
the activity is destroyed.

## Relay configuration

TLS (`wss://`) is enabled by default and requires a certificate trusted by
Android, or a trusted HTTPS proxy in front of WeeChat. The Android app does not
implement the Mac app's trust-on-first-use certificate pinning.

For a plain relay, turn off **Use TLS** to connect over `ws://`. Traffic then
has no TLS encryption; an encrypted VPN can provide transport protection.
TOTP login still requires TLS. Plain HTTP upload/paste endpoints also work
through native HTTP when explicitly configured. The WebView keeps its HTTPS
asset origin, WebCrypto support and mixed-content restrictions.

If your relay restricts WebSocket origins, include the app's origin in the
existing allowed-origins expression. For an Android-only allowlist:

```weechat
/set relay.network.websocket_allowed_origins "^https://appassets\\.androidplatform\\.net$"
```

Keep any existing browser/macOS origins when editing that setting. The app's
connection screen shows the expression appropriate for its origin as well.

## Background behavior

The app resumes and checks/reconnects the relay when you return to it. Native
notifications can be delivered while the WebView process is still running,
but Android may suspend networking or kill the process in the background.
**This version does not guarantee notifications while the phone sleeps.**

There is no foreground service, battery-exemption request, or push backend in
this version. Reliable background alerts need a separate design, such as a
relay-side push companion with FCM. See
[Android's Doze guidance](https://developer.android.com/training/monitoring-device-state/doze-standby).

## Checks

From the repository root:

```sh
python3 tools/test-android-assets.py
cd android
./gradlew assembleDebug assembleRelease lintDebug assembleDebugAndroidTest
./gradlew connectedDebugAndroidTest  # Android 13+ emulator/device
```

`sh tools/check-android.sh` from the repository root runs the packaging tests,
builds both APKs, runs lint, compiles device tests, and compares all five bundled
assets in each APK with the expected sources. CI also runs the device tests on
an Android 16 emulator and uploads the development APK and test reports.

The device tests exercise real WebView startup, secure context and native
defaults, password migration through the bridge, encryption and account
authentication, Back handling, and notification navigation. Use an emulator or
test device: these tests create synthetic buffers and temporary stored data.

Networking tests use local servers with no CORS headers to exercise binary
chunked uploads, PrivateBin ciphertext, plain WebSocket hashed authentication,
cancellation, redirects, authorization stripping, and rejection of untrusted
TLS certificates. The optional `liveJirafeauUploadAndDelete` test is skipped by
default. To run it against an approved host, select a test emulator explicitly:

```sh
adb -s emulator-5580 install -r app/build/outputs/apk/debug/app-debug.apk
adb -s emulator-5580 install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb -s emulator-5580 shell am instrument -w -r \
  -e class 'me.interdo.weave.NativeNetworkTest#liveJirafeauUploadAndDelete' \
  -e liveUploadUrl https://files.interdo.me/ \
  me.interdo.weave.debug.test/androidx.test.runner.AndroidJUnitRunner
```

The opt-in test accepts `https://files.interdo.me/` or `https://files.nixsec.se/`,
uploads a small synthetic file with one-minute expiry, verifies the downloaded
content and deletes that file using its returned deletion token. It sends no
relay credentials or conversation data.

## Versions and distribution

The root `VERSION` sets Android's `versionName`; `versionCode` is
`major * 1000000 + minor * 1000 + patch` (components must be 0–999). The shared
UI displays `development` in Debug and `VERSION` in Release. Optional
`WEAVE_RELEASE_TAG` must equal `v` followed by `VERSION`.

`./gradlew assembleRelease` builds an **unsigned** release APK at
`app/build/outputs/apk/release/app-release-unsigned.apk`. Use Android Studio's
**Generate Signed App Bundle or APK** to produce a signed APK for sideloading
or an AAB for Play distribution. Keep the signing key outside the repository
and retain it for future updates. The initial CI artifact is a development APK;
this branch does not publish an Android release or upload anything to Play.
