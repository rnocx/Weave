#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 680 } });
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
    await page.evaluate(() => {
      Object.assign(settings, { theme: 'dark', density: 'compact', fontSize: '14', clock: '24', groupMessages: false, uploadBackend: 'off' });
      applySettings();
      const texts = [
        ['tao', 'The spacing between timestamps and nicks feels quite wide.'],
        ['roniez', 'Trying a column that fits the names in this conversation.'],
        ['alex', 'The messages still start at the same position.'],
        ['tao', 'That makes it easier to scan down the conversation.'],
        ['roniez', 'Long names have a maximum width, so they cannot push the messages too far across.'],
        ['alex', 'And changing text size recalculates the spacing.'],
      ];
      window.columnLine = (id, nick, message) => ({ id, date: new Date(Date.UTC(2026, 10, 28, 8, 14 + id)).toISOString(),
        prefix: nick, message, tags: ['irc_privmsg', 'nick_' + nick] });
      const b = makeBuffer({ id: 1, number: 1, name: 'irc.libera.#weechat', short_name: '#weechat', type: 'formatted',
        local_variables: { plugin: 'irc', type: 'channel', server: 'libera', nick: 'me' },
        lines: texts.map(([nick, text], i) => columnLine(i, nick, text)) });
      b.lazy = false;
      S.buffers.set(b.id, b); S.active = b.id;
      showScreen('chat'); renderHeader(); renderSidebar(); renderMessages(); renderNicklist();
    });
    fs.mkdirSync(path.join(root, 'work/message-columns'), { recursive: true });
    const bounds = await page.locator('.main').boundingBox();
    const clip = { ...bounds, height: Math.min(300, bounds.height) };
    await page.evaluate(() => { const box = document.querySelector('#msgs'); box.style.setProperty('--nick-w', '128px'); box.style.setProperty('--ts-w', '50px'); });
    await page.screenshot({ path: path.join(root, 'work/message-columns/before.png'), clip });
    await page.evaluate(() => fitMessageColumns());
    await page.screenshot({ path: path.join(root, 'work/message-columns/after.png'), clip });
    assert.ok(await page.evaluate(() => parseFloat(document.querySelector('#msgs').style.getPropertyValue('--nick-w')) < 70), 'short names do not reserve the former 128px');
    const positions = await page.locator('.row .tx').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().left));
    assert.ok(positions.every(left => Math.abs(left - positions[0]) < 1), 'all message text remains aligned');
    const small = await page.evaluate(async () => { await setSetting('fontSize', '10'); return parseFloat(document.querySelector('#msgs').style.getPropertyValue('--nick-w')); });
    const large = await page.evaluate(async () => { await setSetting('fontSize', '20'); return parseFloat(document.querySelector('#msgs').style.getPropertyValue('--nick-w')); });
    assert.ok(large > small, 'column follows actual text size');
    await page.evaluate(() => {
      const line = columnLine(10, 'an_unusually_long_nickname_that_should_be_capped', 'A long nick has a bounded column.');
      activeBuf().lines.push(line); appendLine(line);
    });
    assert.ok(await page.evaluate(() => parseFloat(document.querySelector('#msgs').style.getPropertyValue('--nick-w')) <= 160), 'live long names cannot exceed the cap');
    await page.evaluate(() => setSetting('clock', '24s'));
    assert.ok(await page.locator('.row .ts').first().evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'timestamps with seconds fit at 20px');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator('.row .pf').first().evaluate(el => getComputedStyle(el).textAlign), 'left', 'phone layout stays stacked');
    console.log('Message columns: fitted short names, aligned text, font scaling, live long-name cap, seconds clock, and phone layout passed.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
