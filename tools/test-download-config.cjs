#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
const html = execFileSync('python3', ['-c', 'import sys,zipfile; sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read("weave/index.html"))', path.join(root, 'deploy/dist/weave.zip')], { encoding: 'utf8' });
const configPattern = /(<script id="weave-config" type="application\/json">)[\s\S]*?(<\/script>)/;
const scriptHash = text => text.match(/script-src[^;]*'sha256-([^']+)'/)[1];
async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-download-config-'));
  try {
    assert.deepEqual(JSON.parse(execFileSync('python3', ['-c', 'import sys,zipfile,json; print(json.dumps(sorted(x.filename for x in zipfile.ZipFile(sys.argv[1]).infolist() if not x.is_dir())))', path.join(root, 'deploy/dist/weave.zip')], { encoding: 'utf8' })), ['weave/README.md', 'weave/index.html']);
    for (const [name, config] of [['public', null], ['personal', { mode: 'personal', uploadBackend: 'jirafeau', uploadUrl: 'https://files.example.com/', uploadTime: 'hour' }], ['saved', { mode: 'personal', uploadBackend: 'jirafeau', uploadUrl: 'https://files.example.com/' }], ['invalid', '{"mode":"personal",}'], ['invalid-mode', { mode: 'typo' }], ['version-override', { mode: 'personal', version: '9.9.9' }]]) {
      const content = config == null ? html : html.replace(configPattern, (_, open, close) => open + '\n' + (typeof config === 'string' ? config : JSON.stringify(config, null, 2)) + '\n' + close);
      assert.equal(scriptHash(content), scriptHash(html), 'editing configuration keeps the executable script hash');
      const file = path.join(folder, name + '.html'); fs.writeFileSync(file, content);
      const context = await browser.newContext();
      await context.route(/^https?:/, route => route.abort());
      const page = await context.newPage();
      const requested = [];
      page.on('request', r => requested.push(r.url()));
      if (name === 'saved') await page.addInitScript(() => localStorage.setItem('weave.settings', JSON.stringify({ uploadBackend: 'litterbox' })));
      await page.goto(pathToFileURL(file).href);
      if (['invalid', 'invalid-mode', 'version-override'].includes(name)) {
        assert.match(await page.locator('body').textContent(), /Invalid Weave configuration/);
        assert.equal(await page.locator('#cSubmit').count(), 0, 'invalid configuration must not silently run with other defaults');
      } else {
        assert.equal(await page.evaluate(() => CONFIG.version), version);
        assert.match(await page.locator('#connectionDetails').textContent(), new RegExp(version.replaceAll('.', '\\.')));
        const personal = name !== 'public';
        assert.equal(await page.evaluate(() => PUBLIC), !personal);
        assert.equal(await page.locator('#publicSetup').isVisible(), !personal);
        assert.equal(await page.locator('#personalSetup').isVisible(), personal);
        assert.equal(await page.locator('#cPrivacy').isVisible(), !personal);
        if (personal) assert.equal(await page.locator('#cHost').inputValue(), 'localhost');
        assert.equal(await page.evaluate(() => settings.uploadBackend), name === 'saved' ? 'litterbox' : personal ? 'jirafeau' : 'off');
        if (name === 'personal') {
          assert.equal(await page.evaluate(() => settings.uploadUrl), 'https://files.example.com/');
          assert.equal(await page.evaluate(() => settings.uploadTime), 'hour');
        }
        assert.equal(requested.some(url => /weave\.(js|css)(?:[?#]|$)/.test(url)), false, 'single-file app does not need sibling assets');
      }
      await context.close();
    }
    console.log('Download config: two-file ZIP, release version, public/personal UI, upload defaults, saved preferences, unchanged CSP hash, invalid JSON, and immutable version passed.');
  } finally { await browser.close(); fs.rmSync(folder, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
