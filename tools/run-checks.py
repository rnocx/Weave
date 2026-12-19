#!/usr/bin/env python3
"""Verify the generated bundle, downloadable app, and browser regressions."""
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parent.parent
commands = [[sys.executable, 'tools/build-web.py', '--check'], [sys.executable, 'tools/test-build-web.py'], [sys.executable, 'tools/test-macos-version.py'], [sys.executable, 'tools/test-android-assets.py'], ['node', '--check', 'weave.js'],
            ['sh', 'deploy/build-public.sh', 'https://github.com/rnocx/Weave']]
for name in ['mobile-next-activity', 'native-version', 'native-network', 'mac-block-caret', 'recent-uploads', 'download-config', 'chat-conveniences', 'connection-details', 'irc-tools', 'irc-art', 'appearance', 'message-columns', 'message-filters', 'history-scroll', 'relay-compatibility', 'network-permissions',
             'sidebar-order', 'sidebar-clicks', 'script-controls', 'channel-list', 'app-updates', 'nick-presence', 'notify-levels', 'otr', 'custom-css', 'irc-art-runs']:
    commands.append(['node', 'tools/test-' + name + '.cjs'])
for command in commands:
    subprocess.run(command, cwd=root, check=True)
