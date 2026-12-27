#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.evaluate(() => {
      Object.assign(settings, { syncRead: true, syncCurrent: false, typing: false });
      window.sync = { polls: 0, hotlist: [] };
      for (const id of ['1', '2', '3']) {
        const b = makeBuffer({ id, number: +id, name: 'irc.test.#room' + id, short_name: '#room' + id, type: 'formatted',
          notify: 'all', local_variables: { plugin: 'irc', server: 'test', type: 'channel' } });
        b.lazy = false;
        S.buffers.set(id, b);
      }
      S.active = '1'; S.connected = true; S.ws = {};
      request = async (method, url) => {
        if (url !== '/api/hotlist') return { body: {} };
        sync.polls++;
        if (sync.wait) await sync.wait;
        return { body: sync.hotlist };
      };
      let line = 0;
      sync.add = (id, priority = 1) => onLineAdded(id, { id: ++line, date: '2026-12-27T12:00:00Z', prefix: 'alice',
        message: 'hello', displayed: true, notify_level: priority, tags: [] });
      sync.state = id => { const b = S.buffers.get(id); return [b.unread, b.mentions]; };
      sync.hide = hidden => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        document.dispatchEvent(new Event('visibilitychange'));
      };
      showScreen('chat'); renderSidebar();
    });
    const run = fn => page.evaluate(fn);

    assert.equal(await run(async () => { await syncHotlist(); return sync.polls; }), 0, 'nothing unread, nothing to poll');

    assert.deepEqual(await run(async () => {
      sync.add('2'); sync.add('2', 3); sync.add('3');
      sync.hotlist = [{ buffer_id: 3, count: [0, 1, 0, 0] }];
      await syncHotlist();
      const b = S.buffers.get('2');
      return [sync.state('2'), sync.state('3'), b.lastReadId === b.lines.at(-1).id];
    }), [[0, 0], [1, 0], true], 'only the buffer read in WeeChat clears, and its marker moves');
    assert.equal(await page.locator('#bufList .buf[data-id="2"] .badge').count(), 0);
    assert.equal(await page.locator('#bufList .buf[data-id="3"] .badge').count(), 1);

    assert.deepEqual(await run(async () => {
      sync.add('3'); sync.add('3', 3); sync.add('3');
      await syncHotlist();
      return sync.state('3');
    }), [1, 0], 'read in WeeChat, then one new message');

    assert.deepEqual(await run(async () => {
      markRead(S.buffers.get('3')); sync.add('3', 3);
      sync.hotlist = [{ buffer_id: 3, count: [1, 0, 0, 0] }];
      await syncHotlist();
      return sync.state('3');
    }), [1, 1], 'a level lowered by WeeChat does not hide a mention');

    assert.deepEqual(await run(async () => {
      let release;
      sync.hotlist = [{ buffer_id: 2, count: [0, 5, 0, 0] }, { buffer_id: 3, count: [0, 5, 0, 0] }];
      sync.wait = new Promise(resolve => { release = resolve; });
      const poll = syncHotlist();
      markRead(S.buffers.get('3'));
      release(); await poll; sync.wait = null;
      return [sync.state('2'), sync.state('3')];
    }), [[0, 0], [0, 0]], 'an old reply does not undo a read');

    assert.deepEqual(await run(async () => {
      sync.hide(true); sync.add('1', 3); sync.add('2');
      sync.hotlist = [];
      const before = sync.polls;
      await syncHotlist();
      const hidden = [sync.polls - before, sync.state('1'), sync.state('2')];
      sync.hide(false);
      await new Promise(resolve => setTimeout(resolve, 50));
      return [hidden, sync.polls - before, sync.state('1'), sync.state('2')];
    }), [[0, [1, 1], [1, 0]], 1, [0, 0], [0, 0]], 'a hidden tab does not poll, then catches up once visible');

    assert.deepEqual(await run(async () => {
      sync.add('2'); settings.syncRead = false; const before = sync.polls;
      await syncHotlist();
      const off = [sync.polls - before, sync.state('2')];
      settings.syncRead = true; await syncHotlist();
      return [off, sync.state('2')];
    }), [[0, [1, 0]], [0, 0]], 'the setting turns polling off');

    assert.deepEqual(errors, []);
    console.log('Read sync: WeeChat reads, partial reads, stale replies, hidden tabs and the setting passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
