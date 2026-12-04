# Development and compatibility checks

The hosted runtime uses three static files. The built download embeds its
styles and script in `index.html`, with an editable `weave-config` JSON block
outside the hashed app script. Its ZIP contains only HTML and a README.

Maintained JavaScript lives in `src/`;
`src/manifest.json` defines its order. Rebuild the committed `weave.js` after an
edit with `python3 tools/build-web.py`. No npm packages are needed for this build.

For browser tests, use Node.js 22 or newer and install the development dependency:

```sh
npm ci
npx playwright install chrome
npm test
```

On Linux, use `npx playwright install --with-deps chrome` to install Chrome's
system dependencies as well. `npm test` verifies the source bundle, builds and
checks the website and local ZIP, then runs the browser regression tests.

## Latest stable and upstream main

```sh
npm run test:relays
# Or select one target:
python3 tools/test-weechat.py --target stable
python3 tools/test-weechat.py --target main
```

Each invocation resolves the latest stable release through GitHub's releases
API and/or fetches current `main` directly from `weechat/weechat`. There is no
pinned release number or cached Docker tag. The runner builds a headless relay
from each resolved commit, installs it under `.cache/relay-tests/`, and runs
`tools/test-relay-live.cjs` against a temporary WeeChat profile on loopback.
It never loads your normal WeeChat configuration or connects to IRC networks.
On development relays, it also removes a temporary option from a real `/fset`
list and checks that the received row removals match the server snapshot.
Relay list/raw buffers are checked for metadata-only events. Browser fixtures
cover cleared rows, duplicate removals, reused positions and stale selections.

Builds are cached by exact commit; the refs are fetched again on every run.
`results.json` records each target's ref, full commit, reported version and
pass/fail status. Test logs and CMake logs stay in the same cache directory.
Both targets are attempted even if one fails. Use `--cache /path` for a different
cache or `--jobs 4` to limit compilation parallelism.

This needs Git, Python 3, tar, CMake, a C compiler, pkg-config and WeeChat's
[build dependencies](https://weechat.org/doc/weechat/user/#dependencies).
Scripting runtimes, ncurses UI, spell support and the optional OTR plugin are
disabled for these relay test builds. OTR is outside this test matrix. On macOS,
an existing Homebrew WeeChat development setup supplies the libraries; missing libraries are reported in the CMake log. The CI workflow
lists the Linux packages used for both current targets.

## macOS builds

```sh
npm run test:macos
```

Requires Xcode and XcodeGen. This regenerates the project, builds Debug and
Release, compares the bundled web files with the source, and checks the app's
version metadata. Debug shows **development** in About and connection details;
Release shows `VERSION`. Both keep numeric macOS version fields from `VERSION`.

XcodeGen writes `macos/build/Version.xcconfig`. Regenerate the project after
changing `VERSION`; the build rejects stale settings. Tag builds also reject a
tag that does not match `VERSION`. See [macOS version labels](../macos/README.md#version-labels).
The Xcode target rebuilds `weave.js` before compilation.
Debug runs continue reading the web files from the checkout; after editing
`src/`, regenerate the bundle before reloading the running app with Command-R.
Release runs use their bundled copy.

## Android builds

The Kotlin/WebView shell lives in [`android/`](../android/README.md). Requires
JDK 17+, Python 3, SDK Platform 36 and Build Tools 36.0.0.

```sh
python3 tools/test-android-assets.py
cd android
./gradlew assembleDebug assembleRelease lintDebug assembleDebugAndroidTest
./gradlew connectedDebugAndroidTest # Android 13+ test device or emulator
```

Both builds prepare their own assets directly from the shared sources in
`build/`, adding the Android bridge before the app starts. Browser sources are
never rewritten. Debug displays `development`, Release displays `VERSION`.
Device tests exercise the bridge, encrypted passwords, notifications and Back.
Native-network tests also exercise local HTTP/WebSocket servers, uploads,
encrypted pastes, cancellation, redirects and TLS rejection. The browser suite
checks both native-hook selection and the unchanged browser fallback. See the
[Android checks](../android/README.md#checks) for optional live upload tests.

`sh tools/check-android.sh` combines packaging, both builds, lint and device-test
compilation, then verifies each APK's actual assets. CI also runs the device
tests on an Android 16 emulator and uploads the debug APK and reports.

## Continuous checks

`.github/workflows/checks.yml` runs browser checks, both live relay targets,
and macOS/Android Debug/Release builds on pushes to `main`, version tags (`v*`) and pull
requests. It also
runs weekly and can be started manually, so upstream changes can be tested
without changing Weave. Relay results and logs are uploaded as workflow artifacts.

## Release downloads

`deploy/build-public.sh` stamps the release version, builds the hosted files and
creates `deploy/dist/weave.zip`. The ZIP contains `weave/index.html` and
`weave/README.md`. Its editable JSON configuration is outside the hashed app
script, so changing the mode does not require a new script hash.

`deploy/verify-public.py` checks the archive contents, version, configuration,
script hash and agreement with the hosted files. Browser tests edit the JSON and
check both modes, invalid configuration and standalone startup. Recent-upload
tests cover expiry, local removal, Undo and resume behavior without probing file
URLs.

The release workflow publishes the same ZIP to GitHub and the webserver. Manual
workflow runs only build and check server access. See the [release procedure](../README.md#website-releases).
