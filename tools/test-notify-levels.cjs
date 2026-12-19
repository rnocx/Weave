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
    await page.addInitScript(() => localStorage.setItem('weave.layout', JSON.stringify({
      pinned: ['irc.test.#room'], notify: { 'irc.test.#room': 'none' }, muted: ['irc.test.#other'],
    })));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.evaluate(() => {
      Object.assign(settings, { syncRead: false, syncCurrent: false, typing: false });
      window.notifyTest = { calls: [], notes: [], value: 'highlight' };
      const raw = { id: '2', number: 2, name: 'irc.test.#room', short_name: '#room', type: 'formatted', notify: 'highlight',
        local_variables: { plugin: 'irc', server: 'test', type: 'channel' } };
      notifyTest.raw = raw;
      S.buffers.set('1', makeBuffer({ ...raw, id: '1', number: 1, name: 'core.weechat', local_variables: {} }));
      S.buffers.set('2', makeBuffer(raw));
      for (const b of S.buffers.values()) b.lazy = false;
      S.active = '1'; S.connected = true; S.ws = {};
      showScreen('chat'); renderSidebar();
      notify = (b, line) => notifyTest.notes.push(line.id);
      notifyTest.add = (priority, extra = {}) => onLineAdded('2', { id: Math.random(), date: '2026-12-08T12:00:00Z',
        prefix: 'alice', message: 'hello', displayed: true, notify_level: priority, tags: [], ...extra });
      request = async (method, url, body) => {
        notifyTest.calls.push({ method, url, body });
        if (notifyTest.fail) throw new Error('Rejected');
        if (url === '/api/input') {
          if (body.command.startsWith('/buffer notify ') && !notifyTest.ignoreWrite) notifyTest.value = body.command.split(' ').at(-1);
          if (body.command.startsWith('/allbuf /eval ')) {
            const token = body.command.split(' ').at(-1).split(':')[0];
            notifyTest.raw.local_variables.weave_notify_state = token + ':' + ['none', 'highlight', 'message', 'all'].indexOf(notifyTest.value);
          }
          return {};
        }
        const raw = { ...notifyTest.raw, notify: notifyTest.value };
        if (notifyTest.legacy) delete raw.notify;
        return { body: url.startsWith('/api/buffers?') ? [raw] : raw };
      };
    });
    assert.equal(await page.evaluate(() => notifyLevel(S.buffers.get('2'))), 'highlight', 'server overrides old local mute');
    assert.deepEqual(await page.evaluate(() => [layout.notify, layout.muted, layout.pinned]), [undefined, undefined, ['irc.test.#room']]);
    for (const [level, unread, mentions, notes] of [['none', 0, 0, 0], ['highlight', 2, 2, 2], ['message', 3, 2, 2], ['all', 4, 2, 2]]) {
      const actual = await page.evaluate(level => {
        const b = S.buffers.get('2'); markRead(b); applyNotifyLevel(b, level); notifyTest.notes = [];
        for (let priority = -1; priority <= 3; priority++) notifyTest.add(priority);
        notifyTest.add(3, { displayed: false }); notifyTest.add(3, { tags: ['self_msg'] });
        notifyTest.add(-1, { highlight: true });
        return [b.unread, b.mentions, notifyTest.notes.length];
      }, level);
      assert.deepEqual(actual, [unread, mentions, notes], level + ' live counts and notifications');
      assert.deepEqual(await page.evaluate(level => {
        const b = S.buffers.get('2'); applyHotlist([{ buffer_id: '2', count: [1, 1, 1, 1] }]);
        return [b.unread, b.mentions];
      }, level), [unread, mentions], level + ' reconnect hotlist matches live counts');
    }
    await page.evaluate(() => {
      handleEvent({ event_name: 'buffer_notify_changed', buffer_id: '2', body: { id: '2', notify: 'none' } });
      nextActive();
    });
    assert.equal(await page.evaluate(() => S.active), '1', 'Alt+A skips muted activity');
    for (const [level, icon] of [['highlight', 'at'], ['message', null], ['all', null], ['none', 'bellOff']]) {
      await page.locator('#bufList .buf[data-id="2"]').click({ button: 'right' });
      await page.locator(`.pop-i[data-act="notify"][data-lvl="${level}"]`).click();
      await page.waitForFunction(() => !S.buffers.get('2').notifyBusy);
      assert.equal(await page.evaluate(() => S.buffers.get('2').notify), level);
      assert.equal(await page.evaluate(icon => {
        const indicator = document.querySelector('#bufList .buf[data-id="2"] .b-muted');
        if (!icon) return indicator === null;
        const expected = document.createElement('span');
        expected.innerHTML = ico(icon);
        return indicator?.firstElementChild?.isEqualNode(expected.firstElementChild) ?? false;
      }, icon), true, level + ' sidebar notification icon');
    }
    assert.deepEqual(await page.evaluate(() => notifyTest.calls.filter(c => c.method === 'POST').map(c => c.body)),
      ['highlight', 'message', 'all', 'none'].map(level => ({ buffer_name: 'irc.test.#room', command: '/buffer notify ' + level })));
    await page.evaluate(async () => { notifyTest.fail = true; await setNotifyLevel(S.buffers.get('2'), 'all'); notifyTest.fail = false; });
    assert.equal(await page.evaluate(() => notifyLevel(S.buffers.get('2'))), 'none', 'failed write leaves confirmed value');
    await page.evaluate(async () => { notifyTest.ignoreWrite = true; await setNotifyLevel(S.buffers.get('2'), 'all'); notifyTest.ignoreWrite = false; });
    assert.equal(await page.evaluate(() => notifyLevel(S.buffers.get('2'))), 'none', 'unaccepted command does not change local value');
    await page.evaluate(async () => {
      notifyTest.legacy = true; notifyTest.value = 'highlight';
      const b = S.buffers.get('2'); b.notifyDirect = false; b.notify = null;
      markRead(b); notifyTest.add(1); notifyTest.add(2);
      await refreshNotifyLevels();
    });
    assert.deepEqual(await page.evaluate(() => { const b = S.buffers.get('2'); return [b.notify, b.unread, b.mentions]; }), ['highlight', 1, 1]);
    await page.evaluate(() => setNotifyLevel(S.buffers.get('2'), 'message'));
    assert.equal(await page.evaluate(() => S.buffers.get('2').notify), 'message', 'legacy writes verified through hdata');
    await page.evaluate(async () => { notifyTest.value = 'none'; await refreshNotifyLevels(); });
    assert.equal(await page.evaluate(() => S.buffers.get('2').unread), 0, 'legacy external changes clear ineligible activity');
    await page.evaluate(() => {
      const b = S.buffers.get('2'); applyNotifyLevel(b, 'highlight'); notifyTest.add(2); markRead(b);
      applyNotifyLevel(b, 'message');
    });
    assert.equal(await page.evaluate(() => S.buffers.get('2').unread), 0, 'read counts do not return on setting changes');
    assert.deepEqual(errors, []);
    console.log('WeeChat notifications: all levels, hotlist parity, Alt+A, server changes, writes, failures, legacy reads and migration passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
