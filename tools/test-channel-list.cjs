#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function check(browser, phone) {
  const context = await browser.newContext({ viewport: { width: phone ? 360 : 1440, height: 900 }, isMobile: phone, hasTouch: phone });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
  await page.evaluate(() => {
    Object.assign(settings, { syncRead: false, syncCurrent: false, typing: false, uploadBackend: 'off', theme: 'dark' });
    S.connected = true; S.ws = {}; S.cfg = {};
    window.channelTest = { calls: [], lists: {} };
    channelTest.rows = () => [{ id: 1, y: 0, message: '#shared       50  A channel on each network' },
      { id: 2, y: 1, message: '#weechat      20  WeeChat support' },
      { id: 3, y: 2, message: '#topic         2  A topic with /quit and <html>' }];
    channelTest.raw = server => ({ id: 'list-' + server, name: 'irc.list_' + server, short_name: 'list_' + server,
      number: server === 'alpha' ? 3 : 4, type: 'free', notify: 'all', title: 'Channels: 3 (total: 3)', lines: channelTest.rows(),
      local_variables: { plugin: 'irc', type: 'list', server, channel: server, filter: '*' },
      keys: [{ key: 'up', command: '/list -up' }, { key: 'down', command: '/list -down' }, { key: 'ctrl-j', command: '/list -join' }] });
    request = async (method, url, body) => {
      channelTest.calls.push({ method, url, body });
      if (channelTest.fail) throw new Error('Rejected by relay');
      if (method === 'POST' && url === '/api/input') {
        if (body.command === '/list' && body.buffer_name.startsWith('irc.server.')) {
          const server = body.buffer_name.slice('irc.server.'.length);
          const raw = channelTest.raw(server); channelTest.lists[raw.id] = raw;
          handleEvent({ event_name: 'buffer_opened', buffer_id: raw.id, body: raw });
        } else {
          const raw = Object.values(channelTest.lists).find(b => b.name === body.buffer_name);
          if (raw && body.command.startsWith('n:')) {
            raw.local_variables.filter = body.command;
            raw.lines = channelTest.rows().filter(l => l.message.startsWith('#' + body.command.slice(2)));
            raw.lines.forEach((l, y) => l.y = y);
            handleEvent({ event_name: 'buffer_cleared', buffer_id: raw.id });
            for (const line of raw.lines) onLineAdded(raw.id, line);
          }
          if (raw && body.command === '*') { raw.lines = channelTest.rows(); raw.local_variables.filter = '*'; }
          if (raw && body.command === 's:-users,name2') raw.lines = [...channelTest.rows()].reverse().map((l, y) => ({ ...l, y }));
        }
        return { body: {} };
      }
      const id = url.split('/')[3]?.split('?')[0];
      const raw = channelTest.lists[id];
      if (raw && channelTest.replaceRow) { raw.lines[1] = { id: 4, y: 1, message: '#replaced     99  New result' }; channelTest.replaceRow = false; }
      if (raw && channelTest.disconnect) { S.connected = false; channelTest.disconnect = false; }
      return { body: raw ? structuredClone(raw) : {} };
    };
    onBuffersLoaded(['alpha', 'beta'].map((server, i) => ({ id: 'server-' + server, number: i + 1, name: 'irc.server.' + server,
      short_name: server, type: 'formatted', notify: 'all', local_variables: { plugin: 'irc', type: 'server', server }, lines: [] })));
  });
  if (phone) await page.evaluate(() => openDrawer('#sidebar'));
  await page.locator('.grp-name[data-network="irc:alpha"]').dispatchEvent('contextmenu');
  await page.locator('[data-act="channels"]').click();
  await page.waitForFunction(() => S.active === 'list-alpha');
  assert.equal(await page.locator('#channelListBar').isVisible(), true);
  assert.match(await page.locator('#channelListSelection').textContent(), /^alpha · Select a channel/);
  assert.equal(await page.locator('[data-channel-action="join"]').isDisabled(), true);
  assert.equal(await page.locator('#msgs .chan-link').count(), 0, 'channel names select rows instead of bypassing join verification');
  const idle = () => page.waitForFunction(() => !activeBuf()?.channelBusy);
  await page.locator('.row.free[data-y="1"]').click(); await idle();
  assert.match(await page.locator('#channelListSelection').textContent(), /#weechat · 20 users/);
  assert.equal(await page.locator('.channel-sel').getAttribute('data-y'), '1');
  assert.equal(await page.evaluate(() => channelTest.calls.filter(c => c.method === 'GET' && c.url.includes('lines=1&')).length), 0, 'selection does not download the full list');
  await page.locator('[data-channel-action="join"]').click(); await idle();
  assert.deepEqual(await page.evaluate(() => channelTest.calls.filter(c => c.body?.command.startsWith('/join')).map(c => c.body)),
    [{ buffer_name: 'irc.list_alpha', command: '/join #weechat' }]);

  assert.equal(await page.locator('#channelListBar input').count(), 0);
  await page.locator('#input').fill('n:weechat');
  await page.locator('#btnSend').click();
  await page.waitForFunction(() => document.querySelectorAll('#msgs .row.free[role=button]').length === 1);
  assert.match(await page.locator('.row.free').textContent(), /^#weechat/);
  await page.locator('[data-channel-action="reset"]').click(); await idle();
  assert.equal(await page.locator('.row.free[role=button]').count(), 3);
  await page.locator('[data-channel-action="users"]').click(); await idle();
  assert.equal(await page.locator('.row.free').first().textContent(), '#topic         2  A topic with /quit and <html>');
  await page.locator('.row.free[data-y="0"]').focus();
  await page.keyboard.press('Enter'); await idle();
  assert.equal(await page.locator('.channel-sel').getAttribute('data-y'), '0');
  await page.locator('#input').focus();
  await page.keyboard.press('ArrowDown'); await idle();
  assert.equal(await page.locator('.channel-sel').getAttribute('data-y'), '1');
  await page.keyboard.press('Control+j'); await idle();
  assert.equal(await page.evaluate(() => channelTest.calls.filter(c => c.body?.command.startsWith('/join')).length), 2);

  const joinCount = await page.evaluate(() => channelTest.calls.filter(c => c.body?.command.startsWith('/join')).length);
  await page.evaluate(() => channelTest.replaceRow = true);
  await page.locator('[data-channel-action="join"]').click(); await idle();
  assert.equal(await page.evaluate(() => channelTest.calls.filter(c => c.body?.command.startsWith('/join')).length), joinCount, 'stale rows cannot join a replacement');
  assert.match(await page.locator('#toasts').textContent(), /channel list changed/);
  await page.evaluate(() => openChannelList(S.buffers.get('server-beta')));
  await page.waitForFunction(() => S.active === 'list-beta');
  await page.locator('.row.free[data-y="0"]').click(); await idle();
  await page.locator('[data-channel-action="join"]').click(); await idle();
  assert.deepEqual(await page.evaluate(() => channelTest.calls.filter(c => c.body?.command.startsWith('/join')).at(-1).body),
    { buffer_name: 'irc.list_beta', command: '/join #shared' }, 'the same channel on another network uses its own buffer');
  const opens = await page.evaluate(() => channelTest.calls.filter(c => c.body?.command === '/list').length);
  await page.evaluate(() => openChannelList(S.buffers.get('server-alpha')));
  assert.equal(await page.evaluate(() => S.active), 'list-alpha');
  assert.equal(await page.evaluate(() => channelTest.calls.filter(c => c.body?.command === '/list').length), opens, 'reuse a network list without another LIST request');

  await page.evaluate(() => { channelTest.fail = true; channelListAction('refresh'); }); await idle();
  assert.match(await page.locator('#toasts').textContent(), /Rejected by relay/);
  await page.evaluate(() => { channelTest.fail = false; const b = activeBuf(); b.lines = [{ y: 1, message: 'Empty list of channels, try "$" to refresh list' }]; renderMessages(); });
  assert.equal(await page.locator('.row.free[role=button]').count(), 0, 'empty-state text is not an actionable channel');
  assert.equal(await page.locator('[data-channel-action="join"]').isDisabled(), true);
  assert.match(await page.locator('#channelListSelection').textContent(), /No channels listed/);
  await page.evaluate(() => { S.connected = false; renderChannelListBar(); });
  assert.equal(await page.locator('[data-channel-action="refresh"]').isDisabled(), true);
  assert.deepEqual(await page.evaluate(() => ['#bad;/quit 1 topic', '/quit 1 topic', '-bad 1 topic', '#bad,name 1 topic'].map(message => channelListRow({ message }))), [null, null, null, null]);
  await page.evaluate(() => { S.connected = true; activeBuf().lines = channelTest.rows(); renderMessages(); setConnStatus('ok', 'Connected'); $('#toasts').replaceChildren(); });
  const rect = await page.locator('#channelListBar').boundingBox();
  assert.ok(rect.x >= 0 && rect.x + rect.width <= (phone ? 360 : 1440), 'toolbar stays within the viewport');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no page overflow');
  await page.screenshot({ path: '/tmp/weave-channel-list-' + (phone ? 'phone' : 'desktop') + '.png' });
  await page.evaluate(() => setSetting('theme', 'dark'));
  await page.screenshot({ path: '/tmp/weave-channel-list-' + (phone ? 'phone' : 'desktop') + '-dark.png' });
  assert.deepEqual(errors, []);
  await context.close();
}
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try { await check(browser, false); await check(browser, true); }
  finally { await browser.close(); }
  console.log('Channel lists: network menus, per-network routing, reuse, selection, keyboard, join verification, filter/sort, failures, empty/offline states and phone layout passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
