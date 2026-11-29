#!/bin/sh
# Build both native configurations and verify their shared web resources.
set -eu
cd "$(dirname "$0")/.."
root=$(pwd)
python3 tools/build-web.py
(cd macos && xcodegen generate)
for config in Debug Release; do
    log="$root/macos/build/check-$config.log"
    mkdir -p "$root/macos/build"
    if ! xcodebuild -project macos/Weave.xcodeproj -scheme Weave \
        -configuration "$config" -derivedDataPath macos/build build > "$log" 2>&1; then
        tail -80 "$log"
        exit 1
    fi
    resources="$root/macos/build/Build/Products/$config/Weave.app/Contents/Resources"
    for file in index.html weave.css weave.js; do
        cmp "$root/$file" "$resources/$file"
    done
    python3 - "$root/VERSION" "$resources/../Info.plist" "$config" <<'PYCODE'
import plistlib
from pathlib import Path
import sys
version = Path(sys.argv[1]).read_text().strip()
with open(sys.argv[2], 'rb') as source:
    info = plistlib.load(source)
assert info['CFBundleShortVersionString'] == version, info
assert info['CFBundleVersion'] == version, info
expected = 'development' if sys.argv[3] == 'Debug' else version
assert info['WeaveDisplayVersion'] == expected, info
print('Native ' + sys.argv[3] + ' display version: ' + expected)
PYCODE
    printf '%s\n' "macOS $config build passed; bundled web files match the current source."
done
