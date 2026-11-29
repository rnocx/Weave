#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const fixed = Date.parse('2030-01-01T12:00:00Z');
async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const phone of [false, true]) {
      const context = await browser.newContext({ viewport: { width: phone ? 320 : 1440, height: 900 }, isMobile: phone, hasTouch: phone });
      const page = await context.newPage();
      const network = [];
      await page.route(/^https?:/, route => { network.push(route.request().url()); return route.abort(); });
      await page.clock.install({ time: new Date(fixed) });
      await page.clock.pauseAt(new Date(fixed + 1000));
      await page.addInitScript(({ fixed }) => {
        localStorage.setItem('weave.settings', JSON.stringify({ uploadBackend: 'off' }));
        localStorage.setItem('weave.uploads', JSON.stringify([
          ...Array.from({ length: 12 }, (_, i) => ({ name: 'expired-' + i, url: 'https://files.example/expired-' + i, at: fixed - 10000, size: 10, expires: fixed })),
          { name: 'live.png', url: 'https://files.example/live', deleteUrl: 'https://files.example/delete', at: fixed, size: 1234, expires: fixed + 86400000 },
          { name: 'legacy.txt', url: 'https://files.example/legacy', deleteUrl: 'https://files.example/delete-legacy', at: fixed - 100000, size: 99 },
          { name: 'bin.txt', url: 'https://filebin.net/bin/file', manageUrl: 'https://filebin.net/bin', at: fixed, size: 99, expires: fixed + 86400000 },
          { name: 'forever.txt', url: 'https://files.example/forever', at: fixed, size: 99, uploadTime: 'none', expires: null },
          { name: 'unknown.txt', url: 'https://files.example/unknown', at: fixed, size: 99, expires: 'bad' }
        ]));
      }, { fixed });
      await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
      const stored = () => page.evaluate(() => store.get('uploads', []));
      assert.equal((await stored()).length, 5, 'startup removes expired records beyond the visible ten');
      const ids = (await stored()).map(u => u.id);
      assert.equal(new Set(ids).size, 5, 'legacy records gain stable identities');
      await page.evaluate(() => openSettings('uploads'));
      assert.equal(await page.locator('.ru').count(), 5);
      assert.equal(await page.getByText('Expiry unknown', { exact: true }).count(), 2);
      assert.equal(await page.getByText('No scheduled expiry', { exact: true }).count(), 1);
      assert.equal(await page.locator('.ru-del').count(), 2);
      assert.equal(await page.locator('.ru-man').count(), 1);
      assert.equal(network.length, 0, 'rendering never probes file, delete or manage URLs');
      await page.evaluate(() => renderRecentUploads());
      assert.deepEqual((await stored()).map(u => u.id), ids, 'rerenders preserve entry identities');
      await page.getByRole('button', { name: 'Remove live.png from list', exact: true }).click();
      assert.equal((await stored()).some(u => u.name === 'live.png'), false);
      assert.match(await page.locator('#recentUploadNotice').innerText(), /Removed live.png/);
      await page.locator('#recentUploadUndo').click();
      assert.equal((await stored())[0].name, 'live.png');
      // Simulate another tab adding a record before removal; use identity rather
      // than the displayed row's old index, and retain the newly added entry.
      await page.evaluate(() => {
        const list = readRecentUploads();
        store.set('uploads', [{ id: 'other-tab', name: 'new.txt', url: 'https://files.example/new', size: 1, at: Date.now() }, ...list]);
      });
      await page.getByRole('button', { name: 'Remove legacy.txt from list', exact: true }).click();
      assert.equal((await stored()).some(u => u.name === 'legacy.txt'), false);
      assert.equal((await stored()).some(u => u.id === 'other-tab'), true);
      await page.clock.runFor(8001);
      assert.equal(await page.locator('#recentUploadNotice').isVisible(), false);
      // Exact expiry cleanup while Settings is open, including labels just
      // before the deadline, and protection against Undo reviving an expired item.
      await page.evaluate(() => {
        saveRecentUpload({ name: 'soon.txt', url: 'https://files.example/soon', at: Date.now(), size: 1, expires: Date.now() + 2000 });
      });
      assert.match(await page.locator('.ru').filter({ hasText: 'soon.txt' }).innerText(), /under a minute/);
      await page.clock.runFor(2000);
      assert.equal((await stored()).some(u => u.name === 'soon.txt'), false);
      assert.equal(await page.locator('.ru').filter({ hasText: 'soon.txt' }).count(), 0);
      await page.evaluate(() => saveRecentUpload({ name: 'undo-expiry.txt', url: 'https://files.example/undo-expiry', at: Date.now(), size: 1, expires: Date.now() + 2000 }));
      await page.getByRole('button', { name: 'Remove undo-expiry.txt from list', exact: true }).click();
      await page.clock.runFor(2000);
      await page.locator('#recentUploadUndo').click();
      assert.equal((await stored()).some(u => u.name === 'undo-expiry.txt'), false);
      assert.equal(network.length, 0, 'cleanup and list actions make no remote requests');
      // A storage update refreshes the open list. Returning from a suspended PWA
      // prunes records without waiting for its paused timers to catch up.
      await page.evaluate(() => {
        store.set('uploads', [{ name: 'from-other-tab.txt', url: 'https://files.example/shared', at: Date.now(), size: 1 }]);
        dispatchEvent(new StorageEvent('storage', { key: 'weave.uploads' }));
      });
      assert.equal(await page.locator('.ru-name').textContent(), 'from-other-tab.txt');
      await page.evaluate(() => {
        store.set('uploads', [{ name: 'expired-while-away', url: 'https://files.example/away', at: Date.now(), size: 1, expires: Date.now() - 1 }]);
        document.dispatchEvent(new Event('visibilitychange'));
      });
      assert.deepEqual(await stored(), []);
      assert.match(await page.locator('#recentUploads').textContent(), /None yet/);
      await page.evaluate(() => {
        saveRecentUpload({ name: 'a-very-long-screenshot-filename-for-phone-layout.png', url: 'https://files.example/phone', deleteUrl: 'https://files.example/delete', size: 1234, at: Date.now(), expires: Date.now() + 86400000 });
        saveRecentUpload({ name: 'network-notes.txt', url: 'https://files.example/notes', size: 99, at: Date.now() });
      });
      assert.equal(await page.locator('#settingsDlg .dlg-b').evaluate(el => el.scrollWidth <= el.clientWidth), true, 'narrow Settings has no horizontal overflow');
      if (phone) assert.ok(await page.locator('.ru-remove').first().evaluate(el => el.getBoundingClientRect().height >= 44));
      await page.locator('#recentUploads').scrollIntoViewIfNeeded();
      fs.mkdirSync(path.join(root, 'work/recent-uploads'), { recursive: true });
      await page.screenshot({ path: path.join(root, `work/recent-uploads/${phone ? 'phone' : 'desktop'}.png`), animations: 'disabled' });
      await context.close();
    }
    // Mock the three stages of Jirafeau's API, not a public upload service.
    const page = await browser.newPage();
    await page.route(/^https?:/, r => r.abort());
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
    const metadata = await page.evaluate(async () => {
      settings.uploadBackend = 'jirafeau'; settings.uploadUrl = 'https://files.example/';
      settings.uploadTime = 'hour'; settings.uploadOneTime = true;
      jirafeauInfo = async base => ({ base, capacity: 2000000, maxMB: 10 });
      const calls = [];
      xhrPost = async (url, fields) => {
        calls.push({ url, fields });
        if (url.endsWith('init_async')) {
          settings.uploadTime = 'none'; settings.uploadOneTime = false;
          return { text: 'reference\ncode', status: 200 };
        }
        return { text: url.endsWith('end_async') ? 'hash\ndelete-code' : 'code', status: 200 };
      };
      const start = Date.now();
      const result = await jirafeauUpload({ file: new File(['test'], 'test.txt', { type: 'text/plain' }) });
      const forever = await jirafeauUpload({ file: new File(['test'], 'forever.txt') });
      return { start, result, forever, time: calls[0].fields.time, oneTime: calls[0].fields.one_time_download };
    });
    assert.equal(metadata.result.service, 'jirafeau');
    assert.equal(metadata.result.uploadTime, 'hour');
    assert.equal(metadata.result.oneTime, true);
    assert.equal(metadata.time, 'hour');
    assert.equal(metadata.oneTime, '1');
    assert.ok(Math.abs(metadata.result.expires - metadata.start - 3600000) < 1000, 'expiry uses the actual submitted lifetime even when settings change');
    assert.equal(metadata.forever.expires, null);
    const unknownFilebin = await page.evaluate(async () => {
      xhrSend = async () => ({ status: 201, text: JSON.stringify({ bin: {} }) });
      const result = await filebinUpload({ file: new File(['test'], 'test.txt') });
      store.set('uploads', { invalid: true });
      const repaired = readRecentUploads();
      return { expires: result.expires, repaired, stored: store.get('uploads') };
    });
    assert.equal(unknownFilebin.expires, null, 'missing server expiry is not guessed');
    assert.deepEqual(unknownFilebin.repaired, []);
    assert.deepEqual(unknownFilebin.stored, []);
    await page.close();
    console.log('Recent uploads: expiry pruning and persistence, legacy records, stable removal, Undo, live timers, PWA resume, storage events, no network probes, Jirafeau metadata, and phone layout passed.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
