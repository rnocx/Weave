#!/usr/bin/env python3
"""Package shared Weave sources with the Android-only native bridge."""
import argparse
import json
from pathlib import Path
import re
import runpy

ANDROID = Path(__file__).resolve().parents[1]
ROOT = ANDROID.parent


def prepare(output, version):
    release = (ROOT / 'VERSION').read_text().strip()
    if not re.fullmatch(r'\d+\.\d+\.\d+', release) or version not in ('development', release):
        raise ValueError('Native version must be development or match VERSION')
    output.mkdir(parents=True, exist_ok=True)
    html = (ROOT / 'index.html').read_text()
    config = json.dumps({'mode': 'public', 'uploadBackend': 'off', 'uploadUrl': ''})
    old = '<script src="weave.js"></script>'
    if html.count(old) != 1:
        raise ValueError('Expected exactly one shared script entry point')
    html = html.replace(old, '<script id="weave-config" type="application/json">' + config + '</script>\n'
                        '<script src="NativeBridge.js"></script>\n' + old)
    css = '<link rel="stylesheet" href="weave.css">'
    if html.count(css) != 1:
        raise ValueError('Expected exactly one shared stylesheet')
    html = html.replace(css, css + '\n<link rel="stylesheet" href="android.css">')
    (output / 'index.html').write_text(html)
    (output / 'weave.css').write_bytes((ROOT / 'weave.css').read_bytes())
    # Build directly from src/ without modifying the committed browser bundle.
    build = runpy.run_path(str(ROOT / 'tools/build-web.py'))['build']
    (output / 'weave.js').write_text(build())
    assets = ANDROID / 'app/src/main/assets'
    bridge = 'window.__weaveNativeVersion = ' + json.dumps(version) + ';\n' + (assets / 'NativeBridge.js').read_text()
    (output / 'NativeBridge.js').write_text(bridge)
    (output / 'android.css').write_bytes((assets / 'android.css').read_bytes())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--version', required=True)
    args = parser.parse_args()
    prepare(args.output, args.version)
