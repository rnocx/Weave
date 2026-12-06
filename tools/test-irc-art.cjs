#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
    assert.equal(await page.evaluate(() => isAnsiArt('\x1b[41m \x1b[42m ')), true, 'colour changes between individual cells still count as art');
    assert.equal(await page.evaluate(() => isAnsiArt('Normal  chat')), false, 'ordinary spacing does not trigger terminal rendering');
    await page.evaluate(() => {
      Object.assign(settings, { theme: 'dark', density: 'comfortable', font: 'sans', groupMessages: false });
      applySettings();
      // Include basic, indexed, truecolour, reverse, block glyphs and trailing cells.
      const art = [
        '\x1b[37;46m' + ' '.repeat(64),
        '\x1b[37;46m' + ' '.repeat(24) + '\x1b[48;5;208m' + ' '.repeat(16) + '\x1b[46m' + ' '.repeat(24),
        '\x1b[37;46m' + ' '.repeat(24) + '\x1b[48;5;208m   \x1b[48;2;0;0;0m  \x1b[48;5;208m      \x1b[48;2;0;0;0m  \x1b[48;5;208m   \x1b[46m' + ' '.repeat(24),
        '\x1b[37;46m' + ' '.repeat(24) + '\x1b[48;5;208m' + ' '.repeat(16) + '\x1b[46m' + ' '.repeat(24),
        '\x1b[37;46m' + ' '.repeat(24) + '\x1b[48;5;208m     ROBOT      \x1b[46m' + ' '.repeat(24),
        '\x1b[37;46m' + ' '.repeat(24) + '\x1b[48;5;208m' + ' '.repeat(16) + '\x1b[46m' + ' '.repeat(24),
        '\x1b[37;46m' + ' '.repeat(64),
        '\x1b[30;47;7m' + ' '.repeat(64),
        '\x1b[38;2;255;255;255;48;2;0;0;0m' + ' '.repeat(64),
        '\x1b[38;5;208m' + '█'.repeat(64),
      ];
      window.artLine = (id, message) => ({ id, date: new Date(Date.UTC(2026, 11, 6, 4, 3, id)).toISOString(),
        prefix: '+scroll', message, tags: ['irc_privmsg', 'nick_scroll'] });
      const b = makeBuffer({ id: 1, number: 1, name: 'irc.test.#art', short_name: '#art', type: 'formatted',
        local_variables: { plugin: 'irc', type: 'channel', server: 'test', nick: 'me' },
        lines: [...art.map((text, i) => artLine(i, text)), artLine(20, 'Normal chat still uses the selected font.')] });
      b.lazy = false; S.buffers.set(b.id, b); S.active = b.id;
      showScreen('chat'); renderHeader(); renderSidebar(); renderMessages();
    });
    const verify = async () => {
      const cells = await page.locator('.irc-art .tx').evaluateAll(nodes => nodes.map(node => {
        const bounds = node.getBoundingClientRect(), style = getComputedStyle(node);
        return { x: bounds.x, y: bounds.y, bottom: bounds.bottom, width: bounds.width,
          height: bounds.height, font: style.fontFamily, whiteSpace: style.whiteSpace };
      }));
      assert.equal(cells.length, 10);
      assert.ok(cells.every(cell => cell.font.includes('monospace') && cell.whiteSpace === 'pre'));
      assert.ok(cells.every(cell => Math.abs(cell.x - cells[0].x) < .1 && Math.abs(cell.width - cells[0].width) < .1), 'equal cell counts stay aligned, including trailing spaces and block glyphs');
      for (let i = 1; i < cells.length; i++) assert.ok(Math.abs(cells[i].y - cells[i - 1].bottom) < .1, 'art rows have no gaps or overlap');
      const fill = await page.locator('.irc-art .tx span').first().evaluate(node => {
        const style = getComputedStyle(node), box = node.getBoundingClientRect();
        return { bg: style.backgroundColor, radius: style.borderRadius, height: box.height };
      });
      assert.equal(fill.bg, 'rgb(0, 128, 128)', 'basic terminal background remains opaque');
      assert.equal(fill.radius, '0px', 'cell corners remain square');
      assert.ok(Math.abs(fill.height - cells[0].height) < .1, 'fill covers the full row height');
      const black = await page.locator('.irc-art').nth(8).locator('.tx span').evaluate(node => ({ fg: getComputedStyle(node).color, bg: getComputedStyle(node).backgroundColor }));
      assert.deepEqual(black, { fg: 'rgb(255, 255, 255)', bg: 'rgb(0, 0, 0)' }, 'art truecolours bypass contrast correction');
      assert.equal(await page.locator('.irc-art').nth(1).locator('.tx span').nth(1).evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(255, 135, 0)', 'indexed colour is preserved');
      assert.equal(await page.locator('.irc-art').nth(7).locator('.tx span').evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(0, 0, 0)', 'reverse colours are preserved');
    };
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      for (const theme of ['dark', 'light']) {
        for (const density of ['comfortable', 'compact']) {
          await page.evaluate(async ({ theme, density }) => { await setSetting('theme', theme); await setSetting('density', density); }, { theme, density });
          await verify();
          if (width === 390) {
            assert.ok(await page.locator('#msgs').evaluate(node => node.scrollWidth > node.clientWidth && getComputedStyle(node).overflowX === 'auto'), 'narrow screens scroll the whole artwork instead of wrapping cells');
          }
        }
      }
    }
    for (const font of ['sans', 'mono']) {
      for (const size of ['10', '20']) {
        await page.evaluate(async ({ font, size }) => {
          await setSetting('font', font); await setSetting('fontSize', size); await setSetting('groupMessages', true);
        }, { font, size });
        await verify();
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(async () => {
      await setSetting('font', 'sans');
      await setSetting('fontSize', '14');
      await setSetting('theme', 'dark');
      await setSetting('density', 'comfortable');
      const line = artLine(30, '\x1b[37;46m' + ' '.repeat(64));
      activeBuf().lines.push(line); appendLine(line);
    });
    assert.equal(await page.locator('.irc-art').count(), 11, 'live arrivals use the same art renderer');
    assert.equal(await page.locator('.row:not(.irc-art) .tx').last().evaluate(node => getComputedStyle(node).fontFamily), await page.locator('#msgs').evaluate(node => getComputedStyle(node).fontFamily), 'normal chat keeps its selected font');
    fs.mkdirSync(path.join(root, 'work/irc-art'), { recursive: true });
    await page.locator('.main').screenshot({ path: path.join(root, 'work/irc-art/rendering.png') });
    console.log('IRC art: cell alignment, solid colours, square fills, joined rows, themes, density, mobile scrolling and live messages passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
