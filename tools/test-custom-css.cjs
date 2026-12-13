#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route(/^https?:/, route => route.abort());
    const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href;
    await page.goto(url);
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const before = await bg();
    await page.evaluate(() => openSettings());
    await page.locator('[data-settings-nav=custom]').click();
    await page.locator('#customCssText').fill('body{background:rgb(1,2,3)!important}');
    assert.equal(await bg(), 'rgb(1, 2, 3)', 'CSS applies while typing');
    await page.locator('[data-setting=customCssOn]').evaluate(el => el.click());
    assert.equal(await bg(), before, 'the switch turns it off');
    await page.locator('[data-setting=customCssOn]').evaluate(el => el.click());
    assert.equal(await bg(), 'rgb(1, 2, 3)');

    await page.reload();   // stored in the browser
    assert.equal(await bg(), 'rgb(1, 2, 3)', 'comes back after a reload');
    await page.evaluate(() => openSettings());
    await page.locator('[data-settings-nav=custom]').click();
    assert.equal(await page.locator('#customCssText').inputValue(), 'body{background:rgb(1,2,3)!important}');

    await page.goto(url + '?nocss');
    assert.equal(await bg(), before, '?nocss skips it');

    await page.goto(url);
    await page.evaluate(() => openSettings());
    await page.locator('[data-settings-nav=custom]').click();
    await page.locator('#btnCssClear').click();
    await page.reload();
    assert.equal(await bg(), before, 'Clear removes it for good');
    assert.deepEqual(errors, []);
    console.log('Custom CSS: ok');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
