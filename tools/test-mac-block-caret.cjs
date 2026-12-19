#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

const root = path.resolve(__dirname, '..');
const engine = process.argv.includes('--webkit') ? webkit : chromium;
const origin = 'https://weave.test';
const assets = {
  '/': ['index.html', 'text/html'],
  '/weave.css': ['weave.css', 'text/css'],
  '/weave.js': ['weave.js', 'text/javascript'],
  '/mac.css': ['macos/Weave/mac.css', 'text/css'],
};

async function main() {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
  try {
    const newPage = async native => {
      const page = await browser.newPage({ viewport: { width: 900, height: 720 } });
      page.setDefaultTimeout(7500);
      await page.route(/^https?:/, route => {
        const url = new URL(route.request().url());
        const asset = url.origin === origin && assets[url.pathname];
        if (native && url.origin === origin && url.pathname === '/native-bridge.js') {
          const bridge = fs.readFileSync(path.join(root, 'macos/Weave/NativeBridge.js'), 'utf8');
          const prelude = 'window.webkit = { messageHandlers: { weave: { postMessage: async () => null } } };\n';
          return route.fulfill({ contentType: 'text/javascript', body: prelude + bridge.replaceAll('weave://app/mac.css', '/mac.css') });
        }
        if (!asset) return route.abort();
        let body = fs.readFileSync(path.join(root, asset[0]), 'utf8');
        if (native && url.pathname === '/') body = body.replace('<script src="weave.js">', '<script src="/native-bridge.js"></script>\n<script src="weave.js">');
        return route.fulfill({ contentType: asset[1], body });
      });
      await page.goto(origin);
      return page;
    };
    const web = await newPage(false);
    await web.evaluate(() => openSettings());
    await web.getByRole('button', { name: 'Layout & text' }).click();
    assert.ok(await web.locator('#macBlockCaretRow').isHidden(), 'the option is macOS-only');
    await web.close();

    const page = await newPage(true);
    await page.evaluate(() => {
      const b = makeBuffer({ id: 1, number: 1, name: 'irc.test.#weave', short_name: '#weave', type: 'formatted',
        local_variables: { plugin: 'irc', type: 'channel', server: 'test', nick: 'me' } });
      b.lazy = false;
      S.buffers.set(b.id, b);
      S.active = b.id;
      showScreen('chat');
      renderHeader();
      renderComposer();
      openSettings();
    });
    const field = page.locator('#input');
    const overlay = page.locator('.mac-caret-overlay');
    const block = overlay.locator('span');
    const option = page.getByRole('checkbox', { name: 'Block cursor' });
    const position = () => block.evaluate(el => [parseFloat(el.style.left), parseFloat(el.style.top)]);
    await page.getByRole('button', { name: 'Layout & text' }).click();
    assert.equal(await option.isChecked(), false);
    assert.equal(await overlay.count(), 0, 'disabled settings do not install an overlay');
    await option.locator('..').click();
    await page.locator('#settingsDlg [data-close]').click();
    await field.focus();
    await overlay.waitFor({ state: 'visible' });
    assert.equal(await block.evaluate(el => getComputedStyle(el).animationName), 'mac-caret-blink');
    const empty = await block.boundingBox();
    assert.ok(empty.width > 5 && empty.height > 10);
    const [emptyX, emptyY] = await position();
    await field.fill('Relay is connected.');
    await field.press('Shift+Enter');
    await page.waitForFunction(y => parseFloat(document.querySelector('.mac-caret-overlay span').style.top) > y + 5, emptyY);
    const [secondLineX] = await position();
    assert.ok(Math.abs(secondLineX - emptyX) < 1, 'a trailing newline moves the caret to the next line');
    await field.evaluate(el => el.setSelectionRange(6, 6));
    await page.waitForFunction(x => parseFloat(document.querySelector('.mac-caret-overlay span').style.left) > x + 7, secondLineX);
    await field.evaluate(el => el.setSelectionRange(0, 5));
    await overlay.waitFor({ state: 'hidden' });
    assert.equal(await field.inputValue(), 'Relay is connected.\n');
    assert.ok(await field.evaluate(el => !el.classList.contains('mac-block-caret')));
    await field.evaluate(el => el.setSelectionRange(5, 5));
    await overlay.waitFor({ state: 'visible' });
    await field.dispatchEvent('compositionstart');
    await overlay.waitFor({ state: 'hidden' });
    await field.dispatchEvent('compositionend');
    await overlay.waitFor({ state: 'visible' });
    await field.blur();
    await overlay.waitFor({ state: 'hidden' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await field.focus();
    await overlay.waitFor({ state: 'visible' });
    assert.equal(await block.evaluate(el => getComputedStyle(el).animationName), 'none');

    await page.evaluate(() => { S.history = ['Previous message']; });
    await field.fill('Unsent draft');
    await field.press('ArrowUp');
    assert.equal(await field.inputValue(), 'Previous message');
    await field.press('ArrowDown');
    assert.equal(await field.inputValue(), 'Unsent draft');
    await page.setViewportSize({ width: 580, height: 720 });
    await field.fill('This line can wrap in the composer. '.repeat(120));
    await field.evaluate(el => {
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollTop = el.scrollHeight;
    });
    await overlay.waitFor({ state: 'visible' });
    const [viewport, caret] = await Promise.all([overlay.boundingBox(), block.boundingBox()]);
    assert.ok(await field.evaluate(el => el.scrollTop > 0));
    assert.ok(caret.y < viewport.y + viewport.height && caret.y + caret.height > viewport.y, 'the caret follows the scrolled draft');
    await page.setViewportSize({ width: 900, height: 720 });

    await page.reload();
    await page.evaluate(() => showScreen('chat'));
    await field.focus();
    await overlay.waitFor({ state: 'visible' });
    await page.evaluate(() => openSettings());
    await page.getByRole('button', { name: 'Layout & text' }).click();
    assert.equal(await option.isChecked(), true, 'the preference survives a reload');
    await option.locator('..').click();
    await page.locator('#settingsDlg [data-close]').click();
    await field.focus();
    assert.ok(await overlay.isHidden(), 'toggling the option off restores the native caret');
    console.log('macOS block cursor: availability, saved choice, multiline input and scrolling, history, selection, composition, and Reduce Motion passed.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
