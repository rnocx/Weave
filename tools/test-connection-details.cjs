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

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-local-details-'));
  try {
    execFileSync('python3', ['-c', 'import sys,zipfile; open(sys.argv[2],"wb").write(zipfile.ZipFile(sys.argv[1]).read("weave/index.html"))',
      path.join(root, 'deploy/dist/weave.zip'), path.join(folder, 'index.html')]);
    const page = await browser.newPage();
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.join(folder, 'index.html')).href);
    assert.match(await page.locator('#connectionDetails').textContent(), /Page scheme: file:/, 'ZIP initializes with only its embedded HTML present');
    await page.evaluate(() => {
      window.detailsTest = { fetches: 0 };
      Object.defineProperty(window, 'crypto', { configurable: true, value: {} });
      Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => { throw new TypeError('Unsupported'); } } });
      window.fetch = async () => { detailsTest.fetches++; throw new Error('Unexpected request'); };
      window.WebSocket = class {
        constructor(url, protocols) { detailsTest.socket = this; detailsTest.protocols = protocols; }
        close() {}
      };
      handleConnectFailure = async () => connectFailed('The test socket closed');
      return connect({ host: 'private-relay.example', port: '9000', path: '/private-api-path', tls: true,
        auth: 'auto', password: 'PRIVATE_TEST_PASSWORD', totpEnabled: true, totp: '123456' }, { userInitiated: true });
    });
    const details = await page.locator('#connectionDetails').textContent();
    assert.match(details, /WebCrypto: unavailable/);
    assert.match(details, /WebCrypto unavailable; using plain authentication/);
    assert.match(details, /Opening WebSocket connection/);
    assert.equal(await page.locator('#cConnectStage').textContent(), 'Opening WebSocket connection');
    for (const secret of ['PRIVATE_TEST_PASSWORD', '123456', 'private-relay.example', 'private-api-path']) assert.ok(!details.includes(secret));
    const protocols = await page.evaluate(() => detailsTest.protocols);
    for (const protocol of protocols) assert.ok(!details.includes(protocol));
    assert.equal(await page.evaluate(() => detailsTest.fetches), 0, 'missing WebCrypto bypasses negotiation in the existing auth path');
    await page.evaluate(() => { detailsTest.socket.onerror(); detailsTest.socket.onclose({ code: 1006 }); });
    await page.waitForFunction(() => document.querySelector('#connectionDetails').textContent.includes('Connection failed'));
    assert.match(await page.locator('#connectionDetails').textContent(), /WebSocket closed \(code 1006\)/);
    await page.locator('#connectionDiagnostics summary').click();
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true,
      value: { writeText: async () => { throw new Error('Clipboard unavailable in this local context'); } } }));
    await page.locator('#btnCopyConnectionDetails').click();
    await page.waitForFunction(() => document.querySelector('#connectionCopyStatus').textContent.length > 0);
    assert.ok((await page.locator('#connectionCopyStatus').textContent()).length > 0, 'clipboard fallback explains how to copy from local files');
    console.log('Connection details: standalone ZIP startup, unavailable crypto, visible stages, socket errors, credential redaction, and copy fallback passed.');
  } finally { await browser.close(); fs.rmSync(folder, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
