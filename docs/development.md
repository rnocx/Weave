# Development and compatibility checks

The runtime remains three static files. Maintained JavaScript lives in `src/`;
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

Builds are cached by exact commit; the refs are fetched again on every run.
`results.json` records each target's ref, full commit, reported version and
pass/fail status. Test logs and CMake logs stay in the same cache directory.
Both targets are attempted even if one fails. Use `--cache /path` for a different
cache or `--jobs 4` to limit compilation parallelism.

This needs Git, Python 3, tar, CMake, a C compiler, pkg-config and WeeChat's
[build dependencies](https://weechat.org/doc/weechat/user/#dependencies).
Scripting runtimes, ncurses UI, spell support and the optional OTR plugin are
disabled for these relay test builds. OTR is outside this test matrix. On macOS, an existing Homebrew WeeChat development setup supplies the
libraries; missing libraries are reported in the CMake log. The CI workflow
lists the Linux packages used for both current targets.

## macOS builds

```sh
npm run test:macos
```

Requires Xcode and XcodeGen. This regenerates the project, builds Debug and
Release, and compares each app's bundled HTML, CSS and JavaScript with the
current web build. The Xcode target also rebuilds `weave.js` before compilation.
Debug runs continue reading the web files from the checkout; after editing
`src/`, regenerate the bundle before reloading the running app with Command-R.
Release runs use their bundled copy.

## Continuous checks

`.github/workflows/checks.yml` runs browser checks, both live relay targets,
and macOS Debug/Release builds on pushes to `main` and pull requests. It also
runs weekly and can be started manually, so upstream changes can be tested
without changing Weave. Relay results and logs are uploaded as workflow artifacts.
