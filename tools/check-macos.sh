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
    printf '%s\n' "macOS $config build passed; bundled web files match the current source."
done
