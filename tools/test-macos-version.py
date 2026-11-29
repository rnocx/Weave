#!/usr/bin/env python3
"""Check native version generation and release-tag validation in isolation."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

source = Path(__file__).with_name('macos-version.py')
with tempfile.TemporaryDirectory(prefix='weave-native-version-') as folder:
    root = Path(folder)
    (root / 'tools').mkdir()
    shutil.copy(source, root / 'tools/macos-version.py')
    (root / 'VERSION').write_text('2.3.4\n')
    env = {key: value for key, value in os.environ.items() if key not in ['GITHUB_REF', 'WEAVE_RELEASE_TAG']}

    def run(*args, success=True, extra=None):
        result = subprocess.run([sys.executable, str(root / 'tools/macos-version.py'), *args],
                                env={**env, **(extra or {})}, capture_output=True, text=True)
        assert (result.returncode == 0) == success, result.stdout + result.stderr
        return result

    run('--check', success=False)
    run('--tag', 'v2.3.4')
    generated = root / 'macos/build/Version.xcconfig'
    assert 'WEAVE_RELEASE_VERSION = 2.3.4' in generated.read_text()
    stamp = generated.stat().st_mtime_ns
    run(); run('--check')
    assert generated.stat().st_mtime_ns == stamp
    assert 'does not match' in run('--tag', 'v9.9.9', success=False).stderr
    run('--check', extra={'GITHUB_REF': 'refs/tags/v2.3.4'})
    run('--check', success=False, extra={'GITHUB_REF': 'refs/tags/v2.3.5'})
    (root / 'VERSION').write_text('2.3.5\n')
    assert 'stale' in run('--check', success=False).stderr
    run(); run('--check')
    (root / 'VERSION').write_text('development\n')
    run(success=False)
print('Native version: VERSION settings, matching tags, mismatch rejection and stale-project detection passed.')
