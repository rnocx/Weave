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
      Object.assign(settings, { syncRead: false, syncCurrent: false, typing: false });
      window.otrTest = { sent: [] };
      const priv = { id: '2', number: 2, name: 'irc.test.chloe', short_name: 'chloe', type: 'formatted', notify: 'all',
        local_variables: { plugin: 'irc', server: 'test', type: 'private', nick: 'sam', channel: 'chloe' } };
      S.buffers.set('1', makeBuffer({ ...priv, id: '1', number: 1, name: 'irc.test.#room', short_name: '#room',
        local_variables: { plugin: 'irc', server: 'test', type: 'channel', nick: 'sam' } }));
      S.buffers.set('2', makeBuffer(priv));
      for (const b of S.buffers.values()) b.lazy = false;
      S.active = '2'; S.connected = true; S.ws = {};
      otrTest.commands = ['/join', '/otr', '/query'];
      request = async (method, url, body) => {
        if (url === '/api/completion') return { body: { list: otrTest.commands } };
        otrTest.sent.push(body?.command); return {};
      };
      showScreen('chat'); renderSidebar(); renderHeader(); renderComposer();
    });
    const setVars = vars => page.evaluate(vars => {
      handleEvent({ event_name: 'buffer_localvar_changed', buffer_id: '2', body: { id: '2',
        local_variables: { plugin: 'irc', server: 'test', type: 'private', nick: 'sam', channel: 'chloe', ...vars } } });
    }, vars);
    const label = () => page.locator('#btnOtr').innerText();

    await page.waitForSelector('#btnOtr:not([hidden])');
    assert.equal(await label(), 'OTR status unknown', 'no otr_* variables: do not claim either way');
    assert.equal(await page.locator('#input').getAttribute('placeholder'), 'Message chloe', 'no encrypted hint when unknown');
    await setVars({ otr_encrypted: 'false', otr_authenticated: 'false' });
    assert.equal(await label(), 'Not encrypted', 'private chat without a session');
    assert.equal(await page.locator('#bufList .b-otr').count(), 0, 'no sidebar lock without encryption');
    await setVars({ otr_encrypted: 'true', otr_authenticated: 'false' });
    assert.equal(await label(), 'Encrypted · not verified');
    assert.equal(await page.locator('#bufList .b-otr.encrypted').count(), 1, 'amber sidebar lock');
    assert.equal(await page.locator('#input').getAttribute('placeholder'), 'Message chloe (encrypted)');
    await setVars({ otr_encrypted: 'true', otr_authenticated: 'true' });
    assert.equal(await label(), 'Encrypted · verified');
    assert.equal(await page.locator('#bufList .b-otr.verified').count(), 1, 'green sidebar lock');
    await setVars({ otr_encrypted: 'false', otr_authenticated: 'true' });
    assert.equal(await label(), 'Not encrypted', 'a stale authenticated flag does not count without encryption');

    await page.locator('#btnOtr').click();
    await page.locator('.pop-i[data-act="start"]').click();
    await setVars({ otr_encrypted: 'true', otr_authenticated: 'false' });

    await page.locator('#btnOtr').click();
    await page.locator('.pop-i[data-act="trust"]').click();
    assert.equal(await page.evaluate(() => otrTest.sent.at(-1)), '/otr start', 'trust needs a second click');
    await page.locator('.pop-i[data-act="trust"]').click();
    assert.equal(await page.evaluate(() => otrTest.sent.at(-1)), '/otr trust');

    await page.locator('#btnOtr').click();
    await page.locator('.pop-i[data-act="ask"]').click();
    await page.fill('#otrQuestion', 'Where did we meet?');
    await page.fill('#otrSecret', 'Berlin');
    await page.locator('#otrSubmit').click();
    await page.waitForFunction(() => !$('#otrDlg').open);
    assert.equal(await page.evaluate(() => otrTest.sent.at(-1)), '/otr smp ask "Where did we meet?" "Berlin"');

    await page.locator('#btnOtr').click();
    await page.locator('.pop-i[data-act="respond"]').click();
    await page.fill('#otrSecret', 'say "hi"');
    await page.locator('#otrSubmit').click();
    assert.match(await page.locator('#otrError').innerText(), /Quotes/, 'quotes are rejected');
    await page.fill('#otrSecret', 'Berlin');
    await page.locator('#otrSubmit').click();
    await page.waitForFunction(() => !$('#otrDlg').open);
    assert.equal(await page.evaluate(() => otrTest.sent.at(-1)), '/otr smp respond "Berlin"');

    await page.locator('#btnOtr').click();
    await page.locator('.pop-i[data-act="finish"]').click();
    assert.equal(await page.evaluate(() => otrTest.sent.at(-1)), '/otr finish');

    // A relay without the plugin (stable WeeChat): no control until a chat reports otr_* variables.
    await setVars({});
    await page.evaluate(() => { otrTest.commands = ['/join', '/query']; S.otrPlugin = null; S.otrProbing = false; renderHeader(); });
    await page.waitForFunction(() => S.otrPlugin === false);
    assert.equal(await page.locator('#btnOtr').isHidden(), true, 'hidden when the relay has no /otr command');
    await setVars({ otr_encrypted: 'true', otr_authenticated: 'false' });
    assert.equal(await label(), 'Encrypted · not verified', 'otr_* variables show the control without the probe');

    await page.evaluate(() => { S.active = '1'; renderHeader(); });
    assert.equal(await page.locator('#btnOtr').isHidden(), true, 'channels have no OTR control');
    assert.deepEqual(errors, []);
    console.log('OTR controls: ok');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
