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
        isMobile: phone, hasTouch: phone, reducedMotion: 'reduce' });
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
          modes: '+nt', title: '\x1b[1mRelease notes\x1b[0m at https://weave.test/notes. ' + 'Keep the discussion here. '.repeat(30),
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
      const topbar = page.locator('.topbar');
      const topic = page.locator('#tbTopic');
      const headerHeight = () => topbar.evaluate(el => el.getBoundingClientRect().height);
      const comfortableHeader = await headerHeight();
      assert.ok(comfortableHeader > 28, view + ': comfortable titlebar keeps its existing height');
      assert.equal(await page.locator('#tbTitle .chip').first().isVisible(), !phone);
      assert.equal(await topic.getAttribute('title'), 'Click to expand');
      const composerHeight = () => page.locator('.composer').evaluate(el => el.getBoundingClientRect().height);
      const comfortableComposer = await composerHeight();
      const comfortable = await measure();
      const titlebarSetting = page.getByRole('checkbox', { name: 'Compact channel titlebar' });
      await page.evaluate(() => { closeDrawers(); openSettings(); });
      assert.equal(await titlebarSetting.isChecked(), true, 'existing preferences keep the compact titlebar enabled');
      await page.locator('[data-setting=density] [data-v=compact]').click();
      await titlebarSetting.locator('..').click();
      await page.locator('#settingsDlg [data-close]').click();
      assert.equal(await headerHeight(), comfortableHeader, view + ': Compact density can use the regular titlebar');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.density), 'compact');
      await page.evaluate(() => openSettings());
      await titlebarSetting.locator('..').click();
      await page.locator('#settingsDlg [data-close]').click();
      assert.equal(await headerHeight(), 28, view + ': density switches the channel header immediately');
      assert.equal(await topic.getAttribute('title'), await topic.textContent(), 'hover exposes the full plain-text topic');
      assert.equal(await topic.locator('a').getAttribute('href'), 'https://weave.test/notes');
      assert.equal(await topic.locator('span').first().evaluate(el => getComputedStyle(el).fontWeight), '700');
      assert.ok(await topic.evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis'));
      assert.deepEqual(await page.locator('#btnSearch').evaluate(el => [el.offsetWidth, el.offsetHeight, getComputedStyle(el.querySelector('svg')).width]), [24, 24, '14px']);
      assert.equal(await page.locator('#btnMembers').evaluate(el => getComputedStyle(el).borderRadius), '0px');
      if (phone) await page.evaluate(() => openDrawer('#nicklist'));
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
      assert.equal(await headerHeight(), comfortableHeader, view + ': comfortable titlebar returns immediately');
      assert.equal(await topic.getAttribute('title'), 'Click to expand');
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
        closeDrawers();
        const b = activeBuf();
        b.short_name = '#a-very-long-channel-name-with-no-wrapping';
        b.modes = '+Ccntz ' + 'a-very-long-mode-parameter';
        b.lv.server = 'long.network.example';
        renderHeader();
      });
      assert.ok(await topbar.evaluate(bar => {
        const right = bar.getBoundingClientRect().right;
        const labels = [...bar.querySelectorAll('.t,.chip,.tb-topic')];
        return bar.scrollWidth === bar.clientWidth &&
          bar.querySelector('.tb-actions').getBoundingClientRect().right === right - 8 &&
          labels.every(el => el.clientWidth > 6 && getComputedStyle(el).whiteSpace === 'nowrap');
      }), view + ': long labels fit in one row with the actions right-aligned');
      assert.equal(await page.locator('#tbTitle .tb-modes').getAttribute('title'), '+Ccntz a-very-long-mode-parameter');
      assert.equal(await page.locator('#tbTitle .chip').last().getAttribute('title'), 'long.network.example');
      await topic.click({ position: { x: 8, y: 5 } });
      assert.equal(await page.locator('.tb-topic-full a').getAttribute('href'), 'https://weave.test/notes');
      await page.keyboard.press('Escape');
      await page.evaluate(() => { activeBuf().title = ''; renderHeader(); });
      assert.equal(await topic.isHidden(), true, 'an empty topic takes no space');
      assert.equal(await headerHeight(), 28);
      const members = page.locator('#btnMembers');
      const membersOn = await members.evaluate(el => el.classList.contains('on'));
      const memberBackground = () => members.evaluate(el => getComputedStyle(el).backgroundColor);
      await page.mouse.move(0, 0);
      const beforeToggle = await memberBackground();
      await members.click();
      await page.mouse.move(0, 0);
      assert.equal(await members.evaluate(el => el.classList.contains('on')), !membersOn);
      assert.notEqual(await memberBackground(), beforeToggle, 'the members control shows its active state');
      if (phone) await page.keyboard.press('Escape');
      else await members.click();
      await page.locator('#btnSearch').click();
      assert.equal(await page.locator('#searchBar').isVisible(), true);
      await page.locator('#btnSearch').click();
      assert.equal(await page.locator('#searchBar').isHidden(), true);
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
      await titlebarSetting.locator('..').click();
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
      assert.equal(await titlebarSetting.isChecked(), false, 'the titlebar preference survives a reload');
      await context.close();
    }
    console.log('Appearance: live compact titlebar, topic formatting and overflow, member and search controls, list density, text size, keyboard, and saved settings passed on desktop, phone, and Mac layouts.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
