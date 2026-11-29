#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.evaluate(() => {
      Object.assign(settings, { syncRead: false, syncCurrent: false, uploadBackend: 'off' });
      window.ircTest = { modes: 'i', calls: [], state: '' };
      const server = makeBuffer({ id: 1, number: 1, name: 'irc.unreal', type: 'formatted', local_variables: { plugin: 'irc', type: 'server', server: 'unreal', nick: 'me' } });
      const channel = makeBuffer({ id: 2, number: 2, name: 'irc.unreal.#chat', short_name: '#chat', type: 'formatted', nicklist: true,
        local_variables: { plugin: 'irc', type: 'channel', server: 'unreal', nick: 'me' } });
      channel.nicks.set('me', { name: 'me', prefix: '@' }); channel.nicksLoaded = true;
      server.lazy = channel.lazy = false;
      S.buffers.set('1', server); S.buffers.set('2', channel); S.active = '2'; S.connected = true;
      showScreen('chat'); renderHeader(); renderMessages();
      request = async (method, url, body) => {
        ircTest.calls.push({ method, url, body });
        if (body?.command?.startsWith('/eval /buffer set localvar_set_weave_oper_state ')) {
          const token = body.command.split(' ').at(-1).split(':')[0];
          ircTest.state = token + ':1:' + ircTest.modes;
        }
        if (url.startsWith('/api/buffers/')) return { body: { local_variables: { weave_oper_state: ircTest.state } } };
        return { body: {} };
      };
    });
    await page.evaluate(() => readOperatorStatus());
    assert.equal(await page.locator('#btnModeration').isHidden(), true, 'a channel @ prefix does not grant IRCop tools');
    await page.evaluate(() => { ircTest.modes = 'io'; return readOperatorStatus(); });
    assert.equal(await page.locator('#btnModeration').isVisible(), true);
    await page.locator('#btnModeration').click();
    await page.locator('#modAction').selectOption('kill');
    await page.locator('#modTarget').fill('alice');
    await page.locator('#modReason').fill('Repeated spam');
    await page.locator('#modSubmit').click();
    await page.waitForFunction(() => !document.querySelector('#modSubmit').disabled);
    const kills = () => page.evaluate(() => ircTest.calls.filter(call => call.body?.command?.startsWith('/quote KILL')));
    assert.equal((await kills()).length, 0, 'review never sends a KILL');
    assert.equal(await page.locator('#modPreview').textContent(), '/quote KILL alice :Repeated spam');
    fs.mkdirSync(path.resolve(__dirname, '../work/irc-tools'), { recursive: true });
    await page.locator('#moderationDlg').screenshot({ path: path.resolve(__dirname, '../work/irc-tools/moderation.png') });
    await page.evaluate(() => { ircTest.modes = 'i'; });
    await page.locator('#modSubmit').click();
    await page.waitForFunction(() => !document.querySelector('#modSubmit').disabled);
    assert.equal((await kills()).length, 0, 'losing +o before confirmation prevents the command');
    assert.match(await page.locator('#modError').textContent(), /no longer available/);
    await page.evaluate(() => { ircTest.modes = 'io'; });
    await page.locator('#modSubmit').click();
    await page.waitForFunction(() => !document.querySelector('#modSubmit').disabled);
    assert.equal((await kills()).length, 1);
    assert.equal((await kills())[0].body.buffer_name, 'irc.unreal.#chat');
    assert.equal(await page.locator('#moderationDlg').isVisible(), false);
    assert.equal(await page.evaluate(() => moderationCommand('gline', '*@host.example', '1h', 'Spam')), '/quote GLINE *@host.example 1h :Spam');
    assert.equal(await page.evaluate(() => moderationCommand('ungline', '*@host.example', '', '')), '/quote GLINE -*@host.example');
    assert.equal(await page.evaluate(() => { try { moderationCommand('kill', 'alice\r\nOPER evil', '', 'Spam'); return false; } catch { return true; } }), true);

    await page.evaluate(() => sendInput(activeBuf(), '/whois alice'));
    await page.evaluate(() => {
      const other = makeBuffer({ id: 3, number: 3, name: 'irc.other.#elsewhere', type: 'formatted', local_variables: { plugin: 'irc', type: 'channel', server: 'other' } });
      other.lazy = false; S.buffers.set('3', other); S.active = '3'; renderHeader(); renderMessages();
    });
    assert.equal(await page.locator('#btnModeration').isHidden(), true, 'operator status is scoped to one network');
    await page.evaluate(() => {
      const line = (id, numeric, message) => ({ id, tags: ['irc_' + numeric], displayed: true, date: '2026-11-28T10:00:00Z', prefix: '--', message });
      onLineAdded('3', line(9, '311', '[alice] other network reply'));
      onLineAdded('1', line(10, '311', '[someoneelse] unrelated reply'));
      onLineAdded('1', line(11, '311', '[alice] (user@host.example): Alice'));
      onLineAdded('1', line(12, '318', '[alice] End of WHOIS'));
    });
    assert.equal(await page.locator('.whois-result').count(), 0, 'replies stay in their originating buffer after switching away');
    await page.evaluate(() => activate('2'));
    assert.match(await page.locator('.whois-result').textContent(), /user@host.example/);
    assert.doesNotMatch(await page.locator('.whois-result').textContent(), /unrelated reply/);
    assert.doesNotMatch(await page.locator('.whois-result').textContent(), /other network reply/);
    assert.equal(await page.evaluate(() => activeBuf().lines.length), 0, 'local results do not corrupt server history IDs');
    assert.equal(await page.evaluate(() => S.buffers.get('1').lines.length), 3, 'server history remains intact');
    assert.equal(await page.evaluate(() => IRC_TOOLS.whois.size), 0, 'end-of-WHOIS completes the query');
    await page.locator('#msgs').screenshot({ path: path.resolve(__dirname, '../work/irc-tools/whois.png') });
    await page.evaluate(() => renderMessages());
    assert.match(await page.locator('.whois-result').textContent(), /Alice/);
    assert.equal(await page.locator('.buf-empty').count(), 0, 'WHOIS results replace the empty-buffer placeholder');
    await page.locator('[data-whois-close]').click();
    assert.equal(await page.locator('.whois-result').count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => openModeration());
    await page.locator('#moderationDlg').waitFor({ state: 'visible' });
    assert.ok(await page.locator('#moderationDlg').evaluate(el => el.getBoundingClientRect().right <= innerWidth));
    assert.ok(await page.locator('#moderationDlg .dlg-b').evaluate(el => el.scrollWidth <= el.clientWidth));
    console.log('IRC tools: own +o gating, channel-op distinction, review/confirmation, lost privileges, mask commands, injection rejection, and local WHOIS results passed.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
