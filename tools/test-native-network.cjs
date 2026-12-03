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
    const page = await browser.newPage();
    await page.route('https://weave.test/**', route => {
      const name = new URL(route.request().url()).pathname.slice(1) || 'index.html';
      const type = { 'index.html': 'text/html', 'weave.css': 'text/css', 'weave.js': 'application/javascript' }[name];
      return type ? route.fulfill({ contentType: type, body: fs.readFileSync(path.join(root, name)) }) : route.fulfill({ status: 404 });
    });
    await page.goto('https://weave.test/');
    const fallback = await page.evaluate(async () => {
      window.transportTest = { browser: [], native: [] };
      window.fetch = async (...args) => { transportTest.browser.push(args); return { text: async () => 'browser' }; };
      window.WebSocket = class { constructor(...args) { transportTest.browser.push(args); this.kind = 'browser'; } };
      const options = { method: 'POST', body: 'original body', signal: new AbortController().signal };
      const response = await networkFetch('https://upload.test/', options);
      const socket = networkSocket('wss://relay.test/', ['api.weechat']);
      return { result: await response.text(), socket: socket.kind, optionsPreserved: transportTest.browser[0][1] === options,
        protocols: transportTest.browser[1][1], native: hasNativeRelayTransport() };
    });
    assert.deepEqual(fallback, { result: 'browser', socket: 'browser', optionsPreserved: true, protocols: ['api.weechat'], native: false });
    await page.evaluate(() => {
      window.XMLHttpRequest = class {
        constructor() { this.upload = {}; }
        open(method, url) { transportTest.xhr = { method, url }; }
        send(body) { transportTest.xhr.body = body; this.status = 201; this.responseText = 'browser upload'; this.onload(); }
      };
    });
    assert.deepEqual(await page.evaluate(() => xhrSend('https://files.test/', new Blob(['original']))), { status: 201, text: 'browser upload' });
    assert.deepEqual(await page.evaluate(() => [transportTest.xhr.method, transportTest.xhr.url, transportTest.xhr.body.size]), ['POST', 'https://files.test/', 8]);

    // HTTPS browser pages keep refusing a plain remote relay.
    await page.evaluate(() => {
      connect = async cfg => { transportTest.connected = cfg; };
      $('#cHost').value = 'relay.test'; $('#cPort').value = '9000'; $('#cPass').value = 'password'; $('#cTls').checked = false;
      $('#connectForm').requestSubmit();
    });
    assert.match(await page.locator('#cError').textContent(), /browsers only allow secure relays/);
    assert.equal(await page.evaluate(() => transportTest.connected), undefined);

    const native = await page.evaluate(async () => {
      window.__weaveNetwork = {
        fetch: async (...args) => { transportTest.native.push(args); return { text: async () => 'native' }; },
        upload: async (...args) => { transportTest.native.push(args); return { status: 200, text: 'native upload' }; },
        WebSocket: class { constructor(...args) { transportTest.native.push(args); this.kind = 'native'; } },
      };
      const response = await networkFetch('http://files.test/');
      const socket = networkSocket('ws://relay.test/', ['api.weechat']);
      const upload = await xhrSend('http://files.test/', new Blob(['native']));
      $('#connectForm').requestSubmit();
      return { result: await response.text(), socket: socket.kind, upload, tls: transportTest.connected.tls,
        permission: await relayNetworkPermission({ host: '192.168.1.1' }), browserCalls: transportTest.browser.length };
    });
    assert.deepEqual(native, { result: 'native', socket: 'native', upload: { status: 200, text: 'native upload' }, tls: false,
      permission: { space: 'local', states: [] }, browserCalls: 2 });
    // An HTTP-only hook must not relax the browser's relay policy.
    await page.evaluate(() => { delete window.__weaveNetwork.WebSocket; transportTest.connected = null; $('#connectForm').requestSubmit(); });
    assert.equal(await page.evaluate(() => transportTest.connected), null);
    assert.match(await page.locator('#cError').textContent(), /browsers only allow secure relays/);
    console.log('Native transport selection: unchanged browser fetch/XHR/WebSocket, original arguments, HTTPS relay guard, native HTTP/uploads/socket routing, and native-only permission bypass passed.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
