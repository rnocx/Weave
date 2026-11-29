#!/usr/bin/env python3
"""Check source ordering and stale-bundle failures in an isolated fixture."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

script = Path(__file__).with_name('build-web.py')
with tempfile.TemporaryDirectory(prefix='weave-build-check-') as folder:
    root = Path(folder)
    (root / 'tools').mkdir(); (root / 'src').mkdir()
    shutil.copyfile(script, root / 'tools/build-web.py')
    (root / 'src/manifest.json').write_text(json.dumps(['first.js', 'second.js']))
    (root / 'src/first.js').write_text("'use strict';\nconst first = 1;\n")
    (root / 'src/second.js').write_text('const second = first + 1;\n')

    def run(check=False, success=True):
        command = [sys.executable, str(root / 'tools/build-web.py')]
        result = subprocess.run(command + (['--check'] if check else []), capture_output=True, text=True)
        assert (result.returncode == 0) == success, result.stdout + result.stderr
        return result

    run(check=True, success=False)
    run()
    bundle = (root / 'weave.js').read_text()
    assert bundle.index('const first') < bundle.index('const second')
    run(check=True)
    before = (root / 'weave.js').stat().st_mtime_ns
    run()
    assert (root / 'weave.js').stat().st_mtime_ns == before, 'unchanged builds must not rewrite the file'
    (root / 'src/second.js').write_text('const second = first + 2;\n')
    run(check=True, success=False)
    run(); run(check=True)
    (root / 'src/forgotten.js').write_text('const forgotten = true;\n')
    assert 'every src/*.js' in run(success=False).stderr
print('Web build: ordered sources, stale-bundle rejection, reproducible output, and missing manifest entries passed.')
