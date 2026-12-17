#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });
    const origin = 'https://weave.test';
    const assets = { '/': 'index.html', '/weave.css': 'weave.css', '/weave.js': 'weave.js' };
    await page.route(/^https?:/, route => {
      const { origin: host, pathname } = new URL(route.request().url());
      const asset = host === origin && assets[pathname];
      return asset ? route.fulfill({ path: path.resolve(__dirname, '..', asset) }) : route.abort();
    });
    await page.goto(origin);
    async function setupChat() {
      await page.evaluate(() => {
        Object.assign(settings, { syncCurrent: false, syncRead: false });
        window.activityLine = (id, fields = {}) => ({
          id, date: '2026-12-17T10:00:00Z', prefix: 'mira', tags: ['irc_privmsg', 'nick_mira'],
          message: 'A message to read in the current conversation.', notify_level: 1, ...fields,
        });
        for (const id of [1, 2, 3, 4, 5]) {
          const b = makeBuffer({
            id, number: id, name: 'irc.test.#room' + id, short_name: '#room' + id, type: 'formatted',
            hidden: id === 4, notify: id === 5 ? 'none' : 'all',
            local_variables: { plugin: 'irc', type: 'channel', server: 'test', nick: 'me' },
            lines: id === 1 ? Array.from({ length: 60 }, (_, i) => activityLine(i + 1)) : [],
          });
          b.lazy = false;
          S.buffers.set(b.id, b);
        }
        showScreen('chat');
        activate('1');
      });
    }
    await setupChat();
    const button = page.locator('#btnNextActivity');
    const count = button.locator('.next-activity-count');
    const setting = page.getByRole('checkbox', { name: 'Next activity button' });
    const toggle = page.locator('label.switch').filter({ has: setting });
    const openSettings = () => page.evaluate(() => window.openSettings('chat'));
    const closeSettings = () => page.locator('#settingsDlg [data-close]').click();

    assert.equal(await button.isVisible(), false, 'the button starts off');
    await openSettings();
    assert.equal(await setting.isChecked(), false);
    await toggle.tap();
    assert.equal(await setting.isChecked(), true);
    await closeSettings();
    assert.equal(await button.isVisible(), true);
    assert.equal(await button.isDisabled(), true);
    const bounds = await button.boundingBox();
    assert.ok(bounds.height >= 44 && bounds.y + bounds.height <= (await page.locator('.composer').boundingBox()).y);
    const position = await page.evaluate(() => {
      $('#msgs').scrollTop = 300;
      return { top: $('#msgs').scrollTop, height: $('#msgs').clientHeight };
    });
    await page.evaluate(() => {
      onLineAdded('2', activityLine(61));
      onLineAdded('3', activityLine(62, { highlight: true }));
      onLineAdded('4', activityLine(63, { highlight: true }));
      onLineAdded('5', activityLine(64, { highlight: true }));
    });
    await page.waitForFunction(() => $('.next-activity-count').textContent === '2');
    assert.equal(await page.evaluate(() => S.active), '1', 'incoming activity keeps the current conversation open');
    assert.deepEqual(await page.evaluate(() => ({ top: $('#msgs').scrollTop, height: $('#msgs').clientHeight })), position,
      'incoming activity preserves the chat position and height');

    await page.locator('#input').fill('Unsent draft');
    await button.tap();
    assert.equal(await page.evaluate(() => S.active), '3', 'highlights get priority');
    assert.equal(await count.textContent(), '1');
    assert.equal(await page.evaluate(() => S.buffers.get('1').draft), 'Unsent draft');
    await button.tap();
    assert.equal(await page.evaluate(() => S.active), '2');
    assert.equal(await count.textContent(), '0');
    assert.equal(await button.isDisabled(), true);

    await page.setViewportSize({ width: 844, height: 390 });
    assert.equal(await button.isVisible(), true, 'the button is available in phone landscape');
    await page.setViewportSize({ width: 1200, height: 800 });
    assert.equal(await button.isVisible(), false, 'wide layouts omit the button');
    await page.setViewportSize({ width: 360, height: 720 });
    await page.reload();
    await setupChat();
    assert.equal(await button.isVisible(), true, 'the preference survives a reload');
    await openSettings();
    await toggle.tap();
    await closeSettings();
    assert.equal(await button.isVisible(), false);
    console.log('Mobile next activity: opt-in, responsive placement, stable scroll, unread priority and drafts passed.');
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
