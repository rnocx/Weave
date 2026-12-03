#!/usr/bin/env python3
"""Check Android packaging against shared sources without requiring an SDK."""
import json
from pathlib import Path
import runpy
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
prepare = runpy.run_path(str(ROOT / 'android/tools/prepare-assets.py'))['prepare']


class AndroidAssetsTest(unittest.TestCase):
    def test_shared_sources_and_native_bootstrap(self):
        version = (ROOT / 'VERSION').read_text().strip()
        original = {name: (ROOT / name).read_bytes() for name in ('index.html', 'weave.css', 'weave.js')}
        build = runpy.run_path(str(ROOT / 'tools/build-web.py'))['build']
        with tempfile.TemporaryDirectory() as directory:
            for label in ('development', version):
                output = Path(directory) / label
                prepare(output, label)
                self.assertEqual((output / 'weave.js').read_text(), build())
                self.assertEqual((output / 'weave.css').read_bytes(), original['weave.css'])
                html = (output / 'index.html').read_text()
                self.assertLess(html.index('<script src="NativeBridge.js"'), html.index('<script src="weave.js"'))
                self.assertIn("script-src 'self'", html)
                config = html.split('<script id="weave-config" type="application/json">')[1].split('</script>')[0]
                self.assertEqual(json.loads(config), {'mode': 'public', 'uploadBackend': 'off', 'uploadUrl': ''})
                bridge = (output / 'NativeBridge.js').read_text()
                self.assertTrue(bridge.startswith('window.__weaveNativeVersion = ' + json.dumps(label) + ';'))
                self.assertEqual({p.name for p in output.iterdir()}, {'index.html', 'weave.css', 'weave.js', 'NativeBridge.js', 'android.css'})
        for name, data in original.items():
            self.assertEqual((ROOT / name).read_bytes(), data, name + ' must not be rewritten')

    def test_invalid_native_version_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(ValueError):
                prepare(Path(directory), '9999.9999.9999')


if __name__ == '__main__':
    unittest.main()
