#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const view of ['desktop', 'phone', 'mac']) {
      const phone = view === 'phone';
      const context = await browser.newContext({ viewport: phone ? { width: 320, height: 740 } : { width: 1440, height: 900 },
        isMobile: phone, hasTouch: phone });
      const page = await context.newPage();
      // Use a stable origin: file:// storage persistence varies by browser.
      const origin = 'https://weave.test';
      const assets = { '/': ['index.html', 'text/html'], '/weave.css': ['weave.css', 'text/css'], '/weave.js': ['weave.js', 'text/javascript'] };
      await page.route(/^https?:/, route => {
        const url = new URL(route.request().url());
        const asset = url.origin === origin && assets[url.pathname];
        return asset ? route.fulfill({ contentType: asset[1], body: fs.readFileSync(path.join(root, asset[0])) }) : route.abort();
      });
      await page.addInitScript(() => {
        if (!localStorage.getItem('weave.settings')) {
          localStorage.setItem('weave.settings', JSON.stringify({ fontSize: '15', uploadBackend: 'off' }));
        }
      });
      await page.goto(origin);
      if (view === 'mac') {
        await page.addStyleTag({ content: fs.readFileSync(path.join(root, 'macos/Weave/mac.css'), 'utf8') });
        await page.evaluate(() => document.documentElement.classList.add('native-mac'));
      }
      await page.evaluate(() => {
        const b = makeBuffer({ id: 1, number: 1, name: 'irc.test.#appearance', short_name: '#appearance', type: 'formatted',
          nicklist: true, local_variables: { plugin: 'irc', type: 'channel', server: 'test', nick: 'me' },
          lines: Array.from({ length: 80 }, (_, i) => ({ id: i, date: '2026-11-28T10:00:00Z', prefix: 'alice',
            message: 'A message to check text size and spacing.', tags: ['irc_privmsg', 'nick_alice'] })) });
        b.lazy = false; b.nicksLoaded = true;
        b.nicks.set('alice', { id: 1, name: 'alice', prefix: '@', visible: true });
        b.nicks.set('bob', { id: 2, name: 'bob', prefix: '', visible: true });
        S.buffers.set(b.id, b); S.active = b.id;
        showScreen('chat'); renderHeader(); renderSidebar(); renderMessages(); renderNicklist();
        if (!matchMedia('(min-width: 1081px)').matches) openDrawer('#nicklist');
      });
      const measure = () => page.evaluate(() => {
        const style = selector => getComputedStyle(document.querySelector(selector));
        return { buffer: parseFloat(style('.buf').height), member: parseFloat(style('.nk').height),
          networkGap: parseFloat(style('.grp').marginTop), sectionGap: parseFloat(style('.nl-sec').marginTop),
          bufferMargin: parseFloat(style('.buf').marginTop) };
      });
      await page.locator('#input').fill('asdasd');
      const composerHeight = () => page.locator('.composer').evaluate(el => el.getBoundingClientRect().height);
      const comfortableComposer = await composerHeight();
      const comfortable = await measure();
      await page.evaluate(() => setSetting('density', 'compact'));
      const compact = await measure();
      const compactComposer = await composerHeight();
      assert.equal(await page.locator('#input').inputValue(), 'asdasd', 'density changes preserve the draft');
      if (phone) {
        assert.equal(compactComposer, comfortableComposer, 'touch composer keeps finger-sized controls');
        assert.ok(await page.locator('#btnSend').evaluate(el => el.clientHeight >= 40));
      } else {
        assert.ok(comfortableComposer <= 41, view + ': comfortable composer avoids excess vertical space');
        assert.ok(compactComposer <= 35 && compactComposer < comfortableComposer, view + ': compact composer is shorter');
      }
      await page.locator('#input').fill('first line\nsecond line\nthird line');
      assert.ok(await composerHeight() > compactComposer, view + ': multiline drafts grow');
      assert.ok(await page.locator('#input').evaluate(el => el.scrollHeight <= el.clientHeight + 1), view + ': draft lines remain visible');
      await page.evaluate(() => setSetting('density', 'comfortable'));
      assert.ok(await page.locator('#input').evaluate(el => el.scrollHeight <= el.clientHeight + 1), view + ': changing density resizes multiline drafts');
      await page.locator('#input').fill('asdasd');
      assert.equal(await composerHeight(), comfortableComposer, view + ': deleting extra lines shrinks the composer');
      await page.evaluate(() => setSetting('density', 'compact'));
      assert.equal(await composerHeight(), compactComposer, view + ': changing density resizes an existing single-line draft');
      assert.ok(compact.buffer < comfortable.buffer, view + ': compact buffer rows must be shorter');
      assert.ok(compact.member < comfortable.member, view + ': compact member rows must be shorter');
      assert.ok(compact.sectionGap < comfortable.sectionGap, view + ': compact member groups must be closer');
      assert.ok(compact.buffer >= (phone ? 36 : 24) && compact.member >= (phone ? 34 : 24), view + ': keep usable row targets');
      if (phone) assert.ok(await page.locator('.grp-name').first().evaluate(el => el.getBoundingClientRect().height >= 40));
      await page.evaluate(() => {
        document.querySelector('#msgs').scrollTop = 120; S.pinned = false;
        window.appearanceAnchor = captureScrollAnchor();
      });
      await page.evaluate(() => openSettings());
      const slider = page.getByRole('slider', { name: 'Text size' });
      assert.equal(await slider.inputValue(), '15', 'preserve the old saved size');
      assert.equal(await slider.getAttribute('min'), '10');
      assert.equal(await slider.getAttribute('max'), '20');
      assert.equal(await slider.getAttribute('step'), '1');
      await slider.focus(); await slider.press('Home');
      for (let size = 10; size <= 20; size++) {
        assert.equal(await slider.inputValue(), String(size));
        assert.equal(await page.locator('#fontSizeValue').textContent(), size + ' px');
        assert.equal(await slider.getAttribute('aria-valuetext'), size + ' pixels');
        assert.equal(await page.locator('#msgs').evaluate(el => getComputedStyle(el).fontSize), size + 'px');
        for (const selector of ['.b-name', '.nk-name']) {
          assert.equal(await page.locator(selector).first().evaluate(el => getComputedStyle(el).fontSize), size + 'px', view + ': list text follows the slider');
        }
        assert.ok(await page.locator('.buf').first().evaluate(el => el.clientHeight >= parseFloat(getComputedStyle(el).lineHeight)));
        assert.ok(await page.locator('.nk').first().evaluate(el => el.clientHeight >= parseFloat(getComputedStyle(el).lineHeight)));
        assert.equal(await page.evaluate(() => captureScrollAnchor()?.id), await page.evaluate(() => appearanceAnchor?.id), 'font changes preserve the message being read');
        if (size < 20) await slider.press('ArrowRight');
      }
      if (phone) {
        assert.ok(await page.locator('.font-size-control').evaluate(el => el.getBoundingClientRect().right <= innerWidth));
        assert.equal(await page.locator('#settingsDlg .dlg-b').evaluate(el => el.scrollWidth <= el.clientWidth), true);
      }
      fs.mkdirSync(path.join(root, 'work/appearance'), { recursive: true });
      await page.screenshot({ path: path.join(root, `work/appearance/${view}-settings.png`) });
      // Reopening settings and reloading the document retain the current value.
      await page.locator('#settingsDlg [data-close]').click();
      await page.evaluate(() => openSettings());
      assert.equal(await slider.inputValue(), '20');
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('weave.settings')).fontSize), '20');
      // Reload the same origin. Seed the legacy value only when no settings exist.
      await page.reload();
      await page.evaluate(() => openSettings());
      assert.equal(await page.getByRole('slider', { name: 'Text size' }).inputValue(), '20');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.density), 'compact');
      await context.close();
    }
    console.log('Appearance: compact desktop/phone/mac lists, touch targets, legacy size, all 11 slider steps, keyboard, saved values, and narrow settings layout passed.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
