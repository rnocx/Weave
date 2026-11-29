#!/usr/bin/env python3
"""Verify that the website and its downloadable bundle contain the same release."""
import base64
import hashlib
import json
from pathlib import Path
import re
import sys
from zipfile import BadZipFile, ZipFile


def verify(root, version):
    if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version):
        raise ValueError('expected version must use major.minor.patch')
    hosted_js = (root / 'weave.js').read_text(encoding='utf-8')
    hosted_css = (root / 'weave.css').read_text(encoding='utf-8')
    hosted_html = (root / 'index.html').read_text(encoding='utf-8')
    if f'<meta name="weave-version" content="{version}">' not in hosted_html:
        raise ValueError('website must identify its release version')
    for asset in ['href="weave.css', 'src="weave.js']:
        if f'{asset}?v={version}"' not in hosted_html:
            raise ValueError('website must use versioned CSS and JavaScript URLs')
    with ZipFile(root / 'weave.zip') as archive:
        damaged = archive.testzip()
        if damaged:
            raise ValueError(f'corrupt archive entry: {damaged}')
        files = {entry.filename for entry in archive.infolist() if not entry.is_dir()}
        if files != {'weave/index.html', 'weave/README.md'}:
            raise ValueError('download must contain only index.html and README.md')
        local_html = archive.read('weave/index.html').decode('utf-8')
        readme = archive.read('weave/README.md').decode('utf-8')
        if version not in readme or 'weave-config' not in readme:
            raise ValueError('download instructions must identify the release and configuration block')
    scripts = re.findall(r'<script>([\s\S]*?)</script>', local_html)
    styles = re.findall(r'<style>([\s\S]*?)</style>', local_html)
    if len(scripts) != 1 or len(styles) != 1:
        raise ValueError('download must embed exactly one app script and stylesheet')
    local_js, local_css = scripts[0], styles[0]
    config_pattern = (r'<!-- Deployment defaults: edit this JSON, then reload. See README.md. -->\n'
                      r'<script id="weave-config" type="application/json">\n([\s\S]*?)\n</script>\n')
    configs = re.findall(config_pattern, local_html)
    expected_config = {'mode': 'public', 'uploadBackend': 'off', 'uploadUrl': '', 'uploadTime': 'day'}
    if len(configs) != 1 or json.loads(configs[0]) != expected_config:
        raise ValueError('download must have one editable public-mode configuration block')
    if f'<meta name="weave-version" content="{version}">' not in local_html:
        raise ValueError('download HTML must identify its release version')
    for name, js in [('website', hosted_js), ('download', local_js)]:
        versions = re.findall(r"^  version: '([^']*)'", js, re.M)
        if versions != [version]:
            raise ValueError(f'{name} version {versions!r} does not match {version}')
    expected_url = f'weave.zip?v={version}'
    if re.findall(r"^  downloadUrl: '([^']*)'", hosted_js, re.M) != [expected_url]:
        raise ValueError('website must link to the versioned weave.zip download')
    # The website adds a download link. The rest of its code must match the ZIP.
    without_link, count = re.subn(r"^  downloadUrl: '[^']*'", "  downloadUrl: ''", hosted_js, flags=re.M)
    if count != 1 or without_link != local_js:
        raise ValueError('website JavaScript differs from the download')
    if hosted_css != local_css:
        raise ValueError('website CSS differs from the download')
    if f'<style>{local_css}</style>' not in local_html or f'<script>{local_js}</script>' not in local_html:
        raise ValueError('download HTML does not embed the current CSS and JavaScript')
    digest = base64.b64encode(hashlib.sha256(local_js.encode('utf-8')).digest()).decode('ascii')
    if f"'sha256-{digest}'" not in local_html:
        raise ValueError('download HTML does not authorize the embedded script')
    unbundled_html = re.sub(config_pattern, '', local_html, count=1)
    unbundled_html = unbundled_html.replace(f'<style>{local_css}</style>', '<link rel="stylesheet" href="weave.css">', 1)
    unbundled_html = unbundled_html.replace(f'<script>{local_js}</script>', '<script src="weave.js"></script>', 1)
    unbundled_html = unbundled_html.replace(f"script-src 'self' 'sha256-{digest}'", "script-src 'self'", 1)
    unbundled_html = unbundled_html.replace(
        '<!-- Only Weave\'s own script may run (the embedded script is hash-authorized).',
        '<!-- Only Weave\'s own script may run (no inline or injected scripts).', 1)
    unbundled_html = unbundled_html.replace('href="weave.css"', f'href="weave.css?v={version}"', 1)
    unbundled_html = unbundled_html.replace('src="weave.js"', f'src="weave.js?v={version}"', 1)
    if unbundled_html != hosted_html:
        raise ValueError('website HTML differs from the download')


if __name__ == '__main__':
    try:
        verify(Path(sys.argv[1]), sys.argv[2])
    except (IndexError, OSError, ValueError, KeyError, BadZipFile) as error:
        raise SystemExit(f'verify-public: {error}')
    print(f'Verified website and weave.zip for release {sys.argv[2]}')
