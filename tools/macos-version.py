#!/usr/bin/env python3
"""Generate native version settings from VERSION and validate release tags."""
import argparse
import os
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='reject stale generated settings')
    parser.add_argument('--tag', help='require a release tag matching VERSION')
    args = parser.parse_args()
    version = (ROOT / 'VERSION').read_text().strip()
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError('VERSION must contain major.minor.patch')
    tag = args.tag or os.environ.get('WEAVE_RELEASE_TAG')
    if not tag and os.environ.get('GITHUB_REF', '').startswith('refs/tags/'):
        tag = os.environ['GITHUB_REF'].removeprefix('refs/tags/')
    if tag and tag != 'v' + version:
        raise ValueError(f'release tag {tag!r} does not match VERSION {version!r}')
    output = ROOT / 'macos/build/Version.xcconfig'
    expected = '// Generated from VERSION by tools/macos-version.py.\nWEAVE_RELEASE_VERSION = ' + version + '\n'
    current = output.read_text() if output.exists() else ''
    if current != expected:
        if args.check:
            raise ValueError('native version settings are stale; run xcodegen generate in macos/')
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(expected)
    print('Native version settings: ' + version)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError) as error:
        sys.exit('macos-version: ' + str(error))
