#!/usr/bin/env python3
"""Build and test the latest stable WeeChat release and/or current upstream main."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
UPSTREAM = 'https://github.com/weechat/weechat.git'


def git(repository, *args):
    return subprocess.check_output(['git', '--git-dir=' + str(repository), *args], text=True).strip()


def latest_release():
    request = urllib.request.Request('https://api.github.com/repos/weechat/weechat/releases/latest',
                                     headers={'User-Agent': 'Weave-relay-tests', 'Accept': 'application/vnd.github+json'})
    with urllib.request.urlopen(request, timeout=30) as response:
        release = json.load(response)
    tag = release['tag_name']
    if release.get('prerelease') or release.get('draft') or not re.fullmatch(r'v\d+\.\d+\.\d+', tag):
        raise ValueError(f'not a stable release tag: {tag!r}')
    return tag


def build(repository, revision, cache, jobs):
    folder = cache / revision
    source, build_dir, install = folder / 'source', folder / 'build', folder / 'install'
    binary = install / 'bin/weechat-headless'
    if binary.is_file():
        return binary
    source.mkdir(parents=True, exist_ok=True)
    archive = subprocess.check_output(['git', '--git-dir=' + str(repository), 'archive', revision])
    subprocess.run(['tar', '-x', '-C', str(source)], input=archive, check=True)
    cmake = (source / 'CMakeLists.txt').read_text()
    modern = 'option(BUILD_HEADLESS' in cmake
    flags = {'BUILD_NCURSES' if modern else 'ENABLE_NCURSES': 'OFF',
             'BUILD_HEADLESS' if modern else 'ENABLE_HEADLESS': 'ON',
             'BUILD_SCRIPTING_PLUGINS' if modern else 'ENABLE_SCRIPTS': 'OFF',
             'BUILD_PLUGIN_SPELL' if modern else 'ENABLE_SPELL': 'OFF', 'ENABLE_NLS': 'OFF'}
    # These tests need IRC and relay, without the optional OTR dependency.
    if 'option(BUILD_PLUGIN_OTR' in cmake:
        flags['BUILD_PLUGIN_OTR'] = 'OFF'
    commands = [
        ['cmake', '-S', str(source), '-B', str(build_dir), '-DCMAKE_BUILD_TYPE=Release',
         '-DCMAKE_INSTALL_PREFIX=' + str(install), *['-D' + key + '=' + value for key, value in flags.items()]],
        ['cmake', '--build', str(build_dir), '--parallel', str(jobs)],
        ['cmake', '--install', str(build_dir)],
    ]
    logfile = folder / 'build.log'
    with logfile.open('w') as log:
        for command in commands:
            print(' '.join(command), file=log, flush=True)
            subprocess.run(command, stdout=log, stderr=subprocess.STDOUT, check=True)
    return binary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', choices=['stable', 'main', 'both'], default='both')
    parser.add_argument('--cache', type=Path, default=ROOT / '.cache/relay-tests')
    parser.add_argument('--jobs', type=int, default=min(os.cpu_count() or 2, 8))
    args = parser.parse_args()
    if args.jobs < 1:
        parser.error('--jobs must be positive')
    cache = args.cache.resolve(); cache.mkdir(parents=True, exist_ok=True)
    repository = cache / 'upstream.git'
    if not repository.exists():
        subprocess.run(['git', 'init', '--bare', str(repository)], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([sys.executable, str(ROOT / 'tools/build-web.py'), '--check'], check=True)
    targets = ['stable', 'main'] if args.target == 'both' else [args.target]
    report = {'started_at': datetime.now(timezone.utc).isoformat(), 'targets': []}
    for target in targets:
        result = {'target': target, 'status': 'failed'}
        try:
            ref = latest_release() if target == 'stable' else 'main'
            remote_ref = 'refs/tags/' + ref if target == 'stable' else 'refs/heads/main'
            subprocess.run(['git', '--git-dir=' + str(repository), 'fetch', '--depth=1', UPSTREAM, remote_ref], check=True)
            revision = git(repository, 'rev-parse', 'FETCH_HEAD^{commit}')
            result.update(ref=ref, commit=revision)
            print(f'[{target}] {ref} at {revision}: building isolated headless relay', flush=True)
            binary = build(repository, revision, cache, args.jobs)
            result['version'] = subprocess.check_output([str(binary), '--version'], text=True).strip()
            logfile = cache / (target + '-test.log')
            with logfile.open('w') as log:
                subprocess.run(['node', str(ROOT / 'tools/test-relay-live.cjs'), '--binary', str(binary)],
                               cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, check=True, timeout=120)
            print(logfile.read_text(), end='', flush=True)
            result['status'] = 'passed'
        except Exception as error:
            result['error'] = str(error)
            print(f'[{target}] FAILED: {error}\nLogs: {cache}', file=sys.stderr, flush=True)
        report['targets'].append(result)
        (cache / 'results.json').write_text(json.dumps(report, indent=2) + '\n')
    print('Relay results: ' + str(cache / 'results.json'), flush=True)
    return 0 if all(result['status'] == 'passed' for result in report['targets']) else 1


if __name__ == '__main__':
    sys.exit(main())
