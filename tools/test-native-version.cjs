#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const [native, expected] of [['2.3.4', '2.3.4'], ['development', 'development'], [null, 'development'], ['invalid', 'development']]) {
      const page = await browser.newPage();
      await page.route(/^https?:/, r => r.abort());
      await page.addInitScript(value => { window.__weaveNativeVersion = value; }, native);
      await page.goto(pathToFileURL(path.resolve('index.html')).href);
      assert.equal(await page.evaluate(() => CONFIG.version), expected);
      assert.equal(await page.locator('meta[name="weave-version"]').getAttribute('content'), expected);
      assert.ok((await page.locator('#aboutText').textContent()).includes('Weave ' + expected));
      assert.ok((await page.locator('#connectionDetails').textContent()).includes('Weave: ' + expected));
      await page.close();
    }
    console.log('Native version: release and Debug labels in About, page metadata and connection details; browser defaults preserved.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
