#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.evaluate(() => {
      Object.assign(settings, { syncRead: false, syncCurrent: false, typing: false, groupMessages: false });
      window.presence = { enabled: true, ansi: '\x1b[38;5;242m', awayAnsi: '\x1b[31m', calls: [], hold: false };
      request = async (method, url, body) => {
        presence.calls.push({ method, url, body });
        if (method === 'POST' && url === '/api/input') {
          const token = body.command.match(/weave_nick_style (\w+):/)?.[1];
          if (token) {
            const value = token + ':' + Number(presence.enabled) + ':' + btoa(presence.ansi) + ':' + btoa(presence.awayAnsi);
            if (presence.hold) await new Promise(resolve => { presence.release = () => { presence.snapshot = value; resolve(); }; });
            else presence.snapshot = value;
          }
        }
        return { body: { local_variables: { weave_nick_style: presence.snapshot } } };
      };
      S.connected = true;
      const line = (id, nick) => ({ id, date: '2026-12-04T10:00:00Z', prefix: '\x1b[1;32m' + nick + '\x1b[0m',
        message: 'A message from ' + nick, tags: ['irc_privmsg', 'nick_' + nick] });
      const b = makeBuffer({ id: 'channel', number: 1, name: 'irc.test.#presence', short_name: '#presence', type: 'formatted',
        nicklist: true, local_variables: { plugin: 'irc', type: 'channel', server: 'test', nick: 'me' },
        lines: [line(1, 'alice'), line(2, 'bob'), line(3, 'Nick[One]')] });
      b.lazy = false; S.buffers.set(b.id, b); S.active = b.id;
      presence.nick = (id, name, color_name = 'bar_fg', color = '\x1b[32m') => ({ id, name, visible: true, prefix: '', color_name, color });
      presence.event = (type, body, id = 'channel') => handleEvent({ event_name: type, buffer_id: id, body });
      showScreen('chat'); renderHeader(); renderMessages();
    });
    await page.evaluate(() => readNickStyle());
    assert.equal(await page.locator('.nick.offline').count(), 0, 'unloaded membership must not mark history offline');
    await page.evaluate(() => {
      const b = activeBuf(); b.nicksLoaded = true;
      presence.event('nicklist_nick_added', presence.nick(1, 'alice', 'weechat.color.nicklist_away', '\x1b[31m'));
      presence.event('nicklist_nick_added', presence.nick(2, 'nick{one}', 'darkgray', '\x1b[90m'));
    });
    await page.waitForFunction(() => document.querySelectorAll('.nick.offline').length === 1);
    await page.waitForFunction(() => document.querySelector('.nk[data-nick="alice"]')?.classList.contains('away'));
    assert.equal(await page.locator('.nick[data-nick="bob"]').getAttribute('title'), 'Not in this channel');
    assert.equal(await page.locator('.nick[data-nick="alice"]').getAttribute('class'), 'nick', 'away is still present in the channel');
    assert.equal(await page.locator('.nk[data-nick="nick{one}"]').getAttribute('class'), 'nk', 'an ordinary gray nick is not away');
    assert.equal(await page.locator('.nk[data-nick="alice"]').getAttribute('aria-label'), 'alice (away)');
    assert.equal(await page.locator('.nk[data-nick="alice"] .nk-status').textContent(), '(away)');
    assert.equal(await page.locator('#msgs .nk-status').count(), 0, 'away labels appear only in the member list');
    assert.equal(await page.locator('.nick[data-nick="alice"]').textContent(), 'alice', 'away does not add a chat-history status');
    assert.equal(await page.locator('.nk[data-nick="alice"] .nk-name').evaluate(el => getComputedStyle(el).color),
      await page.evaluate(() => { const el = document.createElement('span'); el.style.color = ansiFg('\x1b[31m'); document.body.append(el); const color = getComputedStyle(el).color; el.remove(); return color; }));
    assert.equal(await page.locator('.nick.offline .a-b').count(), 1, 'offline recoloring preserves the original prefix attributes');
    assert.equal(await page.locator('.nick.offline').evaluate(el => getComputedStyle(el, '::after').content), 'none', 'departed nicknames have no extra label');
    assert.deepEqual(await page.evaluate(() => {
      const el = document.createElement('span');
      el.innerHTML = renderAnsi('\x1b[1;32mbob\x1b[0m waves', { foreground: ansiFg('\x1b[4;38;5;9m'), foregroundNick: 'bob', foregroundStyle: ansiStyle('\x1b[4;38;5;9m') });
      return { underline: el.querySelector('.a-u')?.textContent, bold: el.querySelector('.a-b')?.textContent, text: el.textContent };
    }), { underline: 'bob', bold: 'bob', text: 'bob waves' }, 'configured underline combines with existing nick attributes without affecting action text');
    const awayBefore = await page.locator('.nk[data-nick="alice"] .nk-name').evaluate(el => getComputedStyle(el).color);
    await page.evaluate(() => { presence.awayAnsi = '\x1b[34m'; presence.event('option_changed', { name: 'weechat.color.nicklist_away', value: 'blue' }); });
    await page.waitForFunction(before => getComputedStyle(document.querySelector('.nk[data-nick="alice"] .nk-name')).color !== before, awayBefore);
    assert.deepEqual(await page.evaluate(() => {
      const el = document.createElement('div');
      el.innerHTML = renderAnsi('\x1b[32mbob\x1b[0m waves to bob: https://example.com/', { foreground: 'rgb(255, 0, 0)', foregroundNick: 'bob' });
      document.body.append(el);
      const result = { text: el.textContent, marked: [...el.querySelectorAll('.nick.offline')].map(n => n.textContent),
        color: getComputedStyle(el.querySelector('.nick.offline')).color, href: el.querySelector('a').href };
      el.remove(); return result;
    }), { text: 'bob waves to bob: https://example.com/', marked: ['bob'], color: 'rgb(255, 0, 0)', href: 'https://example.com/' });
    const color = () => page.locator('.nick[data-nick="bob"] > span').evaluate(el => getComputedStyle(el).color);
    const gray = await color();
    await page.evaluate(() => { presence.ansi = '\x1b[31m'; presence.event('option_changed', { name: 'weechat.color.chat_nick_offline', value: 'red' }); });
    await page.waitForFunction(previous => getComputedStyle(document.querySelector('.nick[data-nick="bob"] > span')).color !== previous, gray);
    const red = await color();
    await page.evaluate(() => presence.event('nicklist_nick_added', presence.nick(3, 'BOB')));
    await page.waitForFunction(() => !document.querySelector('.nick[data-nick="bob"]').classList.contains('offline'));
    assert.notEqual(await color(), red, 'rejoining restores the original prefix color');
    await page.evaluate(() => {
      presence.event('nicklist_nick_removing', { id: 3 });
      presence.event('nicklist_nick_changed', presence.nick(1, 'alice'));
    });
    await page.waitForFunction(() => document.querySelector('.nick[data-nick="bob"]').classList.contains('offline'));
    await page.waitForFunction(() => !document.querySelector('.nk[data-nick="alice"]').classList.contains('away'));
    assert.equal(await page.locator('.nk-status').count(), 0, 'returning from away removes the visible status');
    await page.evaluate(() => { presence.enabled = false; presence.event('option_changed', { name: 'weechat.look.color_nick_offline', value: false }); });
    await page.waitForFunction(() => document.querySelectorAll('.nick.offline').length === 0);

    // A changed option during a pending snapshot must not restore stale colors.
    await page.evaluate(() => { presence.hold = true; readNickStyle(); });
    await page.waitForFunction(() => !!presence.release);
    await page.evaluate(() => {
      presence.enabled = true; presence.ansi = '\x1b[34m';
      presence.event('option_changed', { name: 'weechat.look.color_nick_offline', value: true });
      presence.hold = false; presence.release();
    });
    await page.waitForFunction(() => !NICK_STYLE.pending && NICK_STYLE.enabled === true && NICK_STYLE.ansi === '\x1b[34m');
    assert.notEqual(await color(), red);

    await page.evaluate(() => { presence.event('nicklist_nick_changed', { ...presence.nick(2, 'nick{one}'), parent_group_id: 8 }); presence.event('nicklist_group_removing', { id: 8 }); });
    await page.waitForFunction(() => document.querySelector('.nick[data-nick="Nick[One]"]').classList.contains('offline'));
    await page.evaluate(() => { activeBuf().lv.type = 'private'; renderMessages(); });
    assert.equal(await page.locator('.nick.offline').count(), 0, 'private buffers do not infer channel membership');
    await page.evaluate(() => { activeBuf().lv.type = 'channel'; S.active = null; presence.event('nicklist_nick_added', presence.nick(3, 'bob')); S.active = 'channel'; renderMessages(); });
    assert.equal(await page.locator('.nick[data-nick="bob"]').getAttribute('class'), 'nick', 'inactive member updates invalidate the presence cache');
    await page.evaluate(() => { resetNickStyle(); renderMessages(); });
    assert.equal(await page.locator('.nick.offline').count(), 0, 'disconnect resets server-specific configuration');
    assert.deepEqual(errors, []);
    console.log('Nick presence: semantic away colors, loaded membership, IRC case folding, custom offline colors, join/part/rename/group events, config races, private buffers, and reconnect reset passed.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
