#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium, webkit } = require('playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const useWebKit = process.argv.includes('--webkit');
  const browser = await (useWebKit ? webkit : chromium).launch({ headless: true, ...(useWebKit ? {} : { channel: 'chrome' }) });
  try {
    for (const native of [false, true]) {
      const page = await browser.newPage({ viewport: { width: 1180, height: 780 } });
      await page.route(/^https?:/, route => route.abort());
      await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
      if (native) {
        await page.addStyleTag({ content: fs.readFileSync(path.join(root, 'macos/Weave/mac.css'), 'utf8') });
        await page.evaluate(() => document.documentElement.classList.add('native-mac'));
      }
      await page.evaluate(() => {
        S.buffers.clear();
        Object.assign(settings, { syncCurrent: false, syncRead: false });
        for (const id of [1, 2, 3]) {
          const b = makeBuffer({ id, number: id, name: 'irc.test.#room' + id, short_name: '#room' + id, type: 'formatted',
            local_variables: { plugin: 'irc', type: 'channel', server: 'test', nick: 'me' }, lines: [] });
          b.lazy = false; S.buffers.set(b.id, b);
        }
        window.sentCommands = [];
        sendInput = (b, command) => sentCommands.push([b.id, command]);
        showScreen('chat'); activate('1');
      });
      const row = id => page.locator(`.buf[data-id="${id}"]`);
      await page.locator('#input').fill('Keep this draft');
      const bounds = await row(2).boundingBox();
      await page.mouse.move(bounds.x + 30, bounds.y + bounds.height / 2);
      await page.mouse.down();
      assert.equal(await page.evaluate(() => {
        window.pressedBuffer = document.querySelector('.buf[data-id="2"]');
        S.buffers.get('3').unread = 7;
        renderSidebar();
        return pressedBuffer.isConnected;
      }), true, 'an incoming update keeps the pressed target connected');
      await page.mouse.up();
      await page.waitForFunction(() => S.active === '2' && !S.sidebarPress && !S.sidebarPending);
      assert.equal(await page.evaluate(() => S.buffers.get('1').draft), 'Keep this draft');
      assert.equal(await row(3).locator('.badge').textContent(), '7', 'deferred updates appear after the click');

      // Simulate live activity arriving during every subsequent button press.
      await page.evaluate(() => $('#bufList').addEventListener('pointerdown', () => renderSidebar()));
      for (const id of ['3', '1', '2']) {
        await row(id).click();
        await page.waitForFunction(id => S.active === id && !S.sidebarPress, id);
      }
      await row(1).hover();
      await page.locator('[data-close="1"]').click();
      await page.waitForFunction(() => S.closeConfirm?.id === '1' && !S.sidebarPress);
      assert.equal(await page.evaluate(() => S.active), '2', 'close confirmation never switches buffers');
      assert.deepEqual(await page.evaluate(() => sentCommands), [], 'one close click does not leave a channel');
      await page.locator('[data-close="1"]').click();
      await page.waitForFunction(() => !S.sidebarPress);
      assert.deepEqual(await page.evaluate(() => sentCommands), [['1', '/buffer close']]);

      await page.locator('.grp-toggle[data-toggle="irc:test"]').click();
      await page.waitForFunction(() => !!document.querySelector('.grp.collapsed') && !S.sidebarPress);
      await page.locator('.grp-toggle[data-toggle="irc:test"]').click();
      await page.waitForFunction(() => !document.querySelector('.grp.collapsed') && !S.sidebarPress);

      for (const cancel of ['pointercancel', 'blur']) {
        await page.evaluate(cancel => {
          document.querySelector('.buf[data-id="3"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, isPrimary: true, pointerId: 99, pointerType: 'mouse' }));
          renderSidebar();
          if (cancel === 'blur') window.dispatchEvent(new Event('blur'));
          else document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 99 }));
        }, cancel);
        await page.waitForFunction(() => !S.sidebarPress && !S.sidebarPending);
        assert.equal(await page.evaluate(() => S.active), '2', 'canceled presses never activate a row');
      }

      await row(1).dragTo(row(3));
      await page.waitForFunction(() => !S.drag && !S.sidebarPress && !S.sidebarPending);
      assert.equal(await page.evaluate(() => S.active), '2', 'dragging does not activate the dragged buffer');
      assert.deepEqual(await page.locator('.buf').evaluateAll(nodes => nodes.map(n => n.dataset.id)), ['2', '1', '3'], 'native dragging still reorders rows');
      await row(1).focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => S.active === '1');
      await page.close();
    }
    console.log(`Sidebar clicks (${useWebKit ? 'WebKit' : 'Chrome'}): redraw during press, repeated single clicks, drafts, close confirmation, collapse, cancel, drag and keyboard passed with browser/mac styling.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
