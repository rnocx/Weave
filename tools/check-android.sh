#!/bin/sh
# Build both variants and check what actually made it into the APKs.
set -eu
cd "$(dirname "$0")/.."
python3 tools/test-android-assets.py
(cd android && ./gradlew assembleDebug assembleRelease lintDebug assembleDebugAndroidTest --console=plain)
python3 - <<'PY'
from pathlib import Path
import runpy
import tempfile
from zipfile import ZipFile

root = Path.cwd()
prepare = runpy.run_path(str(root / 'android/tools/prepare-assets.py'))['prepare']
version = (root / 'VERSION').read_text().strip()
for variant, label, name in [('debug', 'development', 'app-debug.apk'),
                             ('release', version, 'app-release-unsigned.apk')]:
    apk = root / 'android/app/build/outputs/apk' / variant / name
    with tempfile.TemporaryDirectory() as directory, ZipFile(apk) as archive:
        expected = Path(directory)
        prepare(expected, label)
        # Release optimization may also add Android's own dexopt profiles.
        assets = {name for name in archive.namelist() if name.startswith('assets/') and not name.startswith('assets/dexopt/')}
        assert assets == {'assets/' + p.name for p in expected.iterdir()}, (apk, assets)
        for path in expected.iterdir():
            assert archive.read('assets/' + path.name) == path.read_bytes(), (apk, path.name)
    print(f'{name}: all five packaged web assets match the shared sources; UI version {label}')
PY
