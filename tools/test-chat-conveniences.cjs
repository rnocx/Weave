#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const phone of [false, true]) {
      const context = await browser.newContext({ viewport: { width: phone ? 320 : 1440, height: 850 }, isMobile: phone, hasTouch: phone });
      const page = await context.newPage();
      await page.route(/^https?:/, r => r.abort());
      await page.goto(pathToFileURL(path.resolve('index.html')).href);
      await page.evaluate(() => {
        S.buffers.clear();
        for (let i = 1; i <= 3; i++) {
          const b = makeBuffer({ id: i, number: i, name: 'irc.test.#room' + i, short_name: '#room' + i, type: 'formatted',
            local_variables: { plugin: 'irc', server: 'test', type: 'channel', nick: 'me' },
            lines: [{ id: 1, date: '2026-11-29T10:00:00Z', prefix: 'alice', message: 'https://example.org/story?utm_source=irc#section' }] });
          b.lazy = false; b.unread = i === 2 ? 3 : 0; S.buffers.set(b.id, b);
        }
        S.active = '1'; S.connected = true; S.ws = {};
        window.sent = []; sendInput = (b, text) => sent.push([b.id, text]);
        showScreen('chat'); renderHeader(); renderMessages(); renderSidebar();
      });
      assert.equal(await page.locator('[data-unread-only]').count(), 0);
      await page.evaluate(() => { applyNotifyLevel(S.buffers.get('3'), 'none'); renderSidebar(); });
      assert.deepEqual(await page.locator('#bufList .buf').evaluateAll(rows => rows.map(r => r.dataset.id)), ['1', '2', '3'], 'read and muted channels stay visible');
      await page.evaluate(() => openSettings());
      await page.locator('[data-settings-nav=chat]').click();
      await page.locator('label.switch').filter({ has: page.getByRole('checkbox', { name: 'Show only unread', exact: true }) }).click();
      assert.equal(await page.getByRole('checkbox', { name: 'Show only unread', exact: true }).isChecked(), true);
      await page.locator('#settingsDlg [data-close]').click();
      assert.deepEqual(await page.locator('#bufList .buf').evaluateAll(rows => rows.map(r => r.dataset.id)), ['1', '2'], 'settings toggle keeps current and unread buffers');
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('weave.settings')).unreadOnly), true);
      assert.equal(await page.locator('[data-unread-only]').count(), 0, 'no sidebar toggle');
      await page.evaluate(() => { S.buffers.get('2').unread = 0; renderSidebar(); });
      assert.deepEqual(await page.locator('#bufList .buf').evaluateAll(rows => rows.map(r => r.dataset.id)), ['1']);
      await page.evaluate(() => setSetting('unreadOnly', false));
      assert.deepEqual(await page.locator('#bufList .buf').evaluateAll(rows => rows.map(r => r.dataset.id)), ['1', '2', '3'], 'disabling restores read and muted buffers');
      for (const [first, second, expected] of [[0, 4999, 0], [2500, 2500, 0], [2500, 2501, 1]]) {
        await page.evaluate(([a, b]) => { S.buffers.get('1').unread = a; S.buffers.get('2').unread = b; renderSidebar(); }, [first, second]);
        assert.equal(await page.locator('[data-markall]').count(), expected, 'strict threshold across buffers');
      }
      await page.evaluate(() => { S.buffers.get('1').unread = 0; S.buffers.get('2').unread = 0; renderSidebar(); });
      assert.equal(await page.locator('[data-markall]').count(), 0);
      const submit = text => page.evaluate(text => { $('#input').value = text; submitInput(); }, text);
      // Exercise native clipboard paste, including replacing a selection. The
      // old auto-upload lived in the paste handler, outside submitInput.
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const pastedText = Array.from({ length: 12 }, (_, i) => 'pasted line ' + i).join('\n');
      await page.evaluate(async text => {
        window.pasteUploadCalls = 0;
        window.originalPasteUpload = uploadLongPaste;
        uploadLongPaste = () => pasteUploadCalls++;
        $('#input').value = 'before replace after';
        $('#input').focus(); $('#input').setSelectionRange(7, 14);
        await navigator.clipboard.writeText(text);
      }, pastedText);
      await page.keyboard.press('ControlOrMeta+v');
      await page.waitForFunction(text => $('#input').value === 'before ' + text + ' after', pastedText);
      assert.equal(await page.evaluate(() => pasteUploadCalls), 0, 'native text paste must not upload');
      assert.equal(await page.evaluate(() => activeBuf().draft), 'before ' + pastedText + ' after', 'paste remains in saved draft');
      assert.equal(await page.locator('#composerReviewDlg').evaluate(d => d.open), false, 'pasting leaves text editable');
      await page.locator('#input').press('Enter');
      assert.equal(await page.locator('#composerReviewDlg').evaluate(d => d.open), true, 'Send opens review');
      assert.equal(await page.evaluate(() => pasteUploadCalls), 0);
      await page.locator('[data-review="cancel"]').first().click();
      assert.equal(await page.locator('#input').inputValue(), 'before ' + pastedText + ' after');
      await page.locator('#input').press('Enter');
      await page.locator('[data-review="upload"]').click();
      assert.equal(await page.evaluate(() => pasteUploadCalls), 1, 'explicit review action uploads');
      await page.evaluate(() => { uploadLongPaste = originalPasteUpload; });

      await submit('https://example.org/story#section');
      assert.equal(await page.locator('#composerReviewDlg').evaluate(d => d.open), true);
      assert.equal(await page.evaluate(() => sent.length), 0);
      await page.locator('[data-review="send"]').click();
      assert.equal(await page.evaluate(() => sent.length), 1);
      await submit('https://example.org/story#different');
      assert.equal(await page.evaluate(() => sent.length), 2, 'meaningful fragment stays distinct');
      await submit('one\ntwo\nthree');
      fs.mkdirSync('work/chat-conveniences', { recursive: true });
      await page.locator('#composerReviewDlg').evaluate(d => Promise.all(d.getAnimations().map(a => a.finished)));
      assert.equal(await page.locator('#composerReviewDlg').evaluate(d => { const r = d.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }), true);
      await page.screenshot({ path: `work/chat-conveniences/${phone ? 'phone' : 'desktop'}-review.png`, animations: 'disabled' });
      await page.locator('[data-review="join"]').click();
      assert.equal(await page.evaluate(() => sent.at(-1)[1]), 'one two three');
      await submit('four\nfive');
      await page.locator('[data-review="send"]').click();
      assert.deepEqual(await page.evaluate(() => sent.slice(-2).map(v => v[1])), ['four', 'five']);
      await submit('kept\ndraft');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#input').inputValue(), 'kept\ndraft');
      await submit('old\ndraft');
      const count = await page.evaluate(() => { $('#input').value = 'changed'; return sent.length; });
      await page.locator('[data-review="send"]').click();
      assert.equal(await page.evaluate(() => sent.length), count, 'stale review cannot send');
      await submit('wrong\nbuffer');
      await page.evaluate(() => { S.active = '2'; });
      await page.locator('[data-review="send"]').click();
      assert.equal(await page.evaluate(() => sent.length), count, 'buffer switch cannot redirect reviewed message');
      await page.evaluate(() => { S.active = '1'; window.uploads = 0; uploadLongPaste = () => uploads++; });
      await submit(Array.from({ length: 9 }, (_, i) => 'line ' + i).join('\n'));
      assert.equal(await page.evaluate(() => uploads), 0, 'large pastes do not upload automatically');
      await page.locator('[data-review="upload"]').click();
      assert.equal(await page.evaluate(() => uploads), 1, 'upload requires explicit choice');
      await page.evaluate(() => { settings.warnDuplicateLinks = false; });
      await submit('https://example.org/story#section');
      assert.equal(await page.locator('#composerReviewDlg').evaluate(d => d.open), false);
      await page.evaluate(() => { activeBuf().input_multiline = true; });
      await submit('native\nmultiline');
      assert.equal(await page.locator('#composerReviewDlg').evaluate(d => d.open), true, 'native multiline buffers must also show review');
      assert.equal(await page.locator('[data-review="send"]').textContent(), 'Send multiline message');
      await page.locator('[data-review="send"]').click();
      assert.equal(await page.evaluate(() => sent.at(-1)[1]), 'native\nmultiline');
      await submit('native\nseparate');
      await page.locator('[data-review="separate"]').click();
      assert.deepEqual(await page.evaluate(() => sent.slice(-2).map(v => v[1])), ['native', 'separate']);
      await submit('native\njoined');
      await page.locator('[data-review="join"]').click();
      assert.equal(await page.evaluate(() => sent.at(-1)[1]), 'native joined');
      await page.evaluate(() => { activeBuf().input_multiline = false; });
      await page.evaluate(() => { S.active = '1'; setSetting('terminalKeys', true); $('#input').value = 'hello world'; $('#input').focus(); $('#input').setSelectionRange(11, 11); });
      await page.locator('#input').press('Control+w');
      assert.equal(await page.locator('#input').inputValue(), 'hello ');
      await page.locator('#input').press('Control+a');
      assert.equal(await page.locator('#input').evaluate(e => e.selectionStart), 0);
      await page.locator('#input').press('Control+k');
      assert.equal(await page.locator('#input').inputValue(), '');
      await page.evaluate(() => {
        window.tones = 0;
        notificationAudio = { state: 'running', currentTime: 0, destination: {},
          createOscillator: () => ({ frequency: { setValueAtTime() {} }, connect() {}, disconnect() {}, start() { tones++; }, stop() {} }),
          createGain: () => ({ gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }) };
        settings.notificationSound = false; playNotificationTone();
      });
      assert.equal(await page.evaluate(() => tones), 0);
      await page.evaluate(() => { settings.notificationSound = true; playNotificationTone(); playNotificationTone(); });
      assert.equal(await page.evaluate(() => tones), 1, 'sound bursts are throttled');
      await page.evaluate(() => openSettings());
      assert.equal(await page.locator('#settingsDlg .dlg-b').evaluate(e => e.scrollWidth <= e.clientWidth), true);
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('weave.settings')).terminalKeys), true);
      await context.close();
    }
    console.log('Chat conveniences: desktop and phone passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
