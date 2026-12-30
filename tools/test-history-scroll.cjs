#!/usr/bin/env node
'use strict';

// Run with Playwright available through NODE_PATH, like test-script-controls.cjs.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium, webkit } = require('playwright');

// Lines of uneven height and the reader's state, for the checks below.
async function setUp(page) {
  await page.evaluate(() => {
    Object.assign(settings, { syncRead: false, syncCurrent: false, typing: false, media: false, openAtMarker: true });
    const t = window.scrollTest = {};
    t.line = id => ({ id, date: '2026-11-27T10:00:00Z', prefix: `nick${id % 5}`,
      message: (`Message ${id}: varying lengths keep estimated heights from hiding scroll shifts. `).repeat(id % 4 + 1),
      tags: ['irc_privmsg', `nick_nick${id % 5}`] });
    t.lines = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => t.line(i + from));
    t.raw = lines => ({ id: 're', number: 1, name: 'test.#re', short_name: '#re', type: 'formatted',
      local_variables: { plugin: 'test', type: 'channel' }, lines });
    t.wait = () => new Promise(resolve => setTimeout(resolve, 150));
    t.open = lines => {
      S.buffers.clear();
      const b = makeBuffer(t.raw(lines));
      b.lazy = false;
      S.buffers.set(b.id, b); S.active = b.id; S.connected = true;
      showScreen('chat'); renderHeader(); renderMessages();
      return b;
    };
    t.top = () => {
      const box = document.querySelector('#msgs'), top = box.getBoundingClientRect().top;
      const row = [...box.querySelectorAll('.row[data-id]')].find(r => r.getBoundingClientRect().bottom > top);
      return { id: row.dataset.id, offset: row.getBoundingClientRect().top - top };
    };
    t.read = id => {
      const box = document.querySelector('#msgs');
      box.scrollTop += box.querySelector(`.row[data-id="${id}"]`).getBoundingClientRect().top - box.getBoundingClientRect().top + 5;
      S.pinned = false;
    };
    t.hide = async id => {
      handleEvent({ event_name: 'buffer_line_data_changed', buffer_id: 're', body: { ...t.line(id), displayed: false } });
      await t.wait();
    };
  });
}

// A reconnect reloads every buffer while the relay still has an old read marker.
async function checkReconnect(page) {
  await setUp(page);
  for (const reader of ['at the bottom', 'scrolled up', 'first load']) {
    const result = await page.evaluate(async reader => {
      const t = scrollTest, history = t.lines(301, 500);
      const raw = lines => ({ ...t.raw(lines), last_read_line_id: 350 });
      let reply;
      // Only hold back the history request. Timers send others meanwhile.
      request = (method, url) => url.includes('&nicks=true') ? new Promise(resolve => { reply = resolve; }) : Promise.resolve({ body: null });
      S.buffers.clear(); S.active = null; S.connected = true;
      if (reader === 'first load') store.set('lastBuffer', 'test.#re');
      else {
        t.open(history);
        scrollToBottom();
        if (reader === 'scrolled up') t.read(400);
        await t.wait();
      }
      const state = () => {
        const box = document.querySelector('#msgs'), marker = box.querySelector('.marker');
        const top = marker ? marker.getBoundingClientRect().top - box.getBoundingClientRect().top : -1;
        return { pinned: S.pinned, bottom: box.scrollHeight - box.scrollTop - box.clientHeight < 2,
          markerInView: top >= 0 && top < box.clientHeight };
      };
      // A short preview leaves the others unscrolled until the history arrives.
      onBuffersLoaded([raw(reader === 'at the bottom' ? history.slice(-30) : [history[195], history[199]])]);
      await t.wait();
      const preview = state();
      reply({ body: raw(history) });
      await S.buffers.get('re').loading;
      await t.wait();
      return { preview, loaded: state() };
    }, reader);
    if (reader === 'at the bottom') {
      for (const state of [result.preview, result.loaded]) {
        assert.deepEqual([state.pinned, state.bottom], [true, true], 'a reconnect must keep a reader at the bottom');
      }
    } else {
      assert.deepEqual(result.loaded, { pinned: false, bottom: false, markerInView: true }, `${reader}: open at the marker`);
    }
  }
}

async function checkRenderWindow(page) {
  await setUp(page);
  await page.evaluate(() => { scrollTest.open(scrollTest.lines(1, 600)); scrollTest.read(103); });
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    for (let id = 601; id <= 1300; id++) handleEvent({ event_name: 'buffer_line_added', buffer_id: 're', body: scrollTest.line(id) });
  });
  const before = await page.evaluate(() => scrollTest.top());
  await page.evaluate(() => scrollTest.hide(1299));
  const after = await page.evaluate(() => scrollTest.top());
  assert.equal(after.id, before.id, 'a redraw must keep a message that has left the render window');
  assert.ok(Math.abs(after.offset - before.offset) <= 2, `message moved by ${after.offset - before.offset}px`);
  const firstId = () => page.evaluate(() => Number(document.querySelector('#msgs .row[data-id]').dataset.id));
  const first = await firstId();
  await page.evaluate(async () => { document.querySelector('#msgs').scrollTop = 0; S.pinned = false; await loadOlder(); });
  await page.waitForTimeout(150);
  assert.ok(await firstId() < first, 'older messages must still load afterwards');
}

async function checkHiddenTopRow(page) {
  await setUp(page);
  await page.evaluate(() => { scrollTest.open(scrollTest.lines(1, 200)); scrollTest.read(100); });
  await page.waitForTimeout(150);
  const before = await page.evaluate(() => scrollTest.top());
  await page.evaluate(id => scrollTest.hide(id), Number(before.id));
  const after = await page.evaluate(() => scrollTest.top());
  assert.equal(after.id, String(Number(before.id) + 1), 'stay next to a top message that gets hidden');
  assert.ok(Math.abs(after.offset) <= 2, `next message is ${after.offset}px from the top`);
}

async function checkSavedScrollback(page) {
  await setUp(page);
  for (const openAtMarker of [true, false]) {
    const result = await page.evaluate(async openAtMarker => {
      const t = scrollTest;
      const sent = [];
      const origSend = sendInput;
      sendInput = (b, cmd) => sent.push(`${b.id}:${cmd}`);
      try {
        Object.assign(settings, { openAtMarker, syncRead: true });
        const a = makeBuffer(t.raw(t.lines(1, 200)));
        const b = makeBuffer({ ...t.raw(t.lines(1, 50)), id: 'other', number: 2, name: 'test.#other', short_name: '#other' });
        a.lazy = b.lazy = false;
        S.buffers.clear();
        S.buffers.set(a.id, a); S.buffers.set(b.id, b);
        S.active = a.id; S.connected = true;
        showScreen('chat'); renderHeader(); renderMessages();
        t.read(80);
        await t.wait();
        const before = t.top();
        const prevRead = a.lastReadId;

        // Switch away while scrolled up, let new messages arrive, and come back.
        activate(b.id);
        const sentOnLeave = sent.slice();
        for (let id = 201; id <= 215; id++) handleEvent({ event_name: 'buffer_line_added', buffer_id: a.id, body: t.line(id) });
        const afterLeave = a.lastReadId;
        sent.length = 0;
        activate(a.id);
        await t.wait();
        const returned = t.top();
        const returnedPinned = S.pinned;
        const returnedNewCount = S.newCount;
        const jumpText = document.querySelector('#jump span').textContent;
        const sentOnReturn = sent.slice();

        // Jumping to bottom clears the saved anchor; switching away and back follows openAtMarker.
        scrollToBottom();
        activate(b.id);
        handleEvent({ event_name: 'buffer_line_added', buffer_id: a.id, body: t.line(216) });
        activate(a.id);
        await t.wait();
        const box = document.querySelector('#msgs');
        const atBottomAfterCatchUp = box.scrollHeight - box.scrollTop - box.clientHeight < 2;

        // markAllRead clears savedAnchor on inactive buffers (same path as syncHotlist).
        t.read(80);
        await t.wait();
        activate(b.id);
        markAllRead();
        const clearedByMarkAll = a.savedAnchor === null;

        // Reconnect while lazy with a live line arriving before ensureLoaded resolves.
        const history = t.lines(1, 200);
        let reply;
        const origReq = request;
        request = (method, url) => url.includes('&nicks=true') ? new Promise(resolve => { reply = resolve; }) : Promise.resolve({ body: null });
        try {
          activate(a.id);
          t.read(80);
          await t.wait();
          const savedBeforeReconnect = t.top();
          onBuffersLoaded([{ ...t.raw(history.slice(-30)), last_read_line_id: 190 }]);
          await t.wait();
          handleEvent({ event_name: 'buffer_line_added', buffer_id: a.id, body: t.line(201) });
          await t.wait();
          reply({ body: { ...t.raw(history), last_read_line_id: 190 } });
          await S.buffers.get(a.id).loading;
          await t.wait();
          const afterReconnect = t.top();
          const afterReconnectNewCount = S.newCount;
          return {
            before, returned, returnedPinned, returnedNewCount, jumpText,
            readUnchanged: afterLeave === prevRead,
            noUnreadSentOnLeave: !sentOnLeave.includes('re:/buffer set unread'),
            noHotlistClearedOnReturn: !sentOnReturn.includes('re:/buffer set hotlist -1'),
            atBottomAfterCatchUp,
            clearedByMarkAll,
            savedBeforeReconnect,
            afterReconnect,
            afterReconnectPinned: S.pinned,
            afterReconnectNewCount,
          };
        } finally { request = origReq; }
      } finally {
        sendInput = origSend;
        settings.syncRead = false;
      }
    }, openAtMarker);
    assert.equal(result.readUnchanged, true, `openAtMarker=${openAtMarker}: leaving mid-scrollback must not advance lastReadId`);
    assert.equal(result.noUnreadSentOnLeave, true, `openAtMarker=${openAtMarker}: leaving mid-scrollback must not send /buffer set unread`);
    assert.equal(result.noHotlistClearedOnReturn, true, `openAtMarker=${openAtMarker}: returning mid-scrollback must not clear hotlist`);
    assert.equal(result.returned.id, result.before.id, `openAtMarker=${openAtMarker}: returning mid-scrollback must keep the visible message`);
    assert.ok(Math.abs(result.returned.offset - result.before.offset) <= 2, `scrollback moved by ${result.returned.offset - result.before.offset}px`);
    assert.equal(result.returnedPinned, false, `openAtMarker=${openAtMarker}: returning mid-scrollback must stay unpinned`);
    assert.equal(result.returnedNewCount, 15, `openAtMarker=${openAtMarker}: expected 15 new messages on return`);
    assert.equal(result.jumpText, '15 new messages');
    if (!openAtMarker) assert.equal(result.atBottomAfterCatchUp, true, 'after catching up with openAtMarker=false, re-entry opens at latest');
    assert.equal(result.clearedByMarkAll, true, 'markAllRead must clear savedAnchor');
    assert.equal(result.afterReconnect.id, result.savedBeforeReconnect.id, 'live line during lazy reconnect must not wipe savedAnchor');
    assert.equal(result.afterReconnectPinned, false, 'reconnect mid-scrollback must stay unpinned');
    assert.equal(result.afterReconnectNewCount, 1, 'live line during lazy reconnect must be counted in jump pill');
  }
}

// Long new messages must not end up taller than the space scrolled for them.
async function checkLongLiveLines(page) {
  await setUp(page);
  await page.evaluate(() => { scrollTest.open(scrollTest.lines(1, 300)); scrollToBottom(); });
  await page.waitForTimeout(150);
  for (let id = 301; id <= 315; id++) {
    const result = await page.evaluate(async id => {
      const line = scrollTest.line(id);
      if (id % 3 === 0) line.message = 'A long message that wraps onto a great many lines. '.repeat(30);
      handleEvent({ event_name: 'buffer_line_added', buffer_id: 're', body: line });
      await scrollTest.wait();
      const box = document.querySelector('#msgs');
      return { pinned: S.pinned, gap: box.scrollHeight - box.scrollTop - box.clientHeight };
    }, id);
    assert.ok(result.pinned && result.gap < 2, `line ${id} left the reader ${result.gap}px above the bottom, pinned ${result.pinned}`);
  }
}

// Safari handles off-screen rows differently from Chrome, so both run every check.
const ENGINES = {
  Chrome: () => chromium.launch({ channel: 'chrome', headless: true }),
  WebKit: () => webkit.launch({ headless: true }).catch(error => {
    throw new Error(`WebKit did not start. Install it with: npx playwright install webkit\n${error.message}`);
  }),
};

async function run(engine) {
  const browser = await ENGINES[engine]();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.evaluate(() => {
      Object.assign(settings, { syncRead: false, syncCurrent: false, typing: false, media: false });
      window.historyTest = {};
      historyTest.line = id => ({ id, date: '2026-11-27T10:00:00Z', prefix: `nick${id % 5}`,
        message: (`Message ${id}: varying lengths keep estimated heights from hiding scroll shifts. `).repeat(id % 4 + 1),
        tags: ['irc_privmsg', `nick_nick${id % 5}`] });
      historyTest.reset = () => {
        const b = makeBuffer({ id: 'history-test', number: 1, name: 'irc.test.#history', short_name: '#history',
          type: 'formatted', local_variables: { plugin: 'irc', type: 'channel', nick: 'me' },
          lines: Array.from({ length: 200 }, (_, i) => historyTest.line(i + 301)) });
        Object.assign(b, { lazy: false, hasMore: true, fetched: 200 });
        S.buffers.set(b.id, b); S.active = b.id; S.connected = true;
        showScreen('chat'); renderHeader(); renderMessages();
        return b;
      };
      historyTest.reset();
      historyTest.position = () => {
        const box = document.querySelector('#msgs'), top = box.getBoundingClientRect().top;
        const row = [...box.querySelectorAll('.row[data-id]')].find(r => r.getBoundingClientRect().bottom > top);
        return { id: row.dataset.id, offset: row.getBoundingClientRect().top - top };
      };
      request = () => new Promise(resolve => { historyTest.reply = resolve; });
    });
    // Read a partially visible message while an older-history request is pending.
    await page.evaluate(() => { const box = document.querySelector('#msgs'); box.scrollTop = 400; S.pinned = false; });
    await page.waitForTimeout(100);
    await page.evaluate(() => { historyTest.pending = loadOlder(); });
    await page.waitForFunction(() => !!historyTest.reply);
    await page.evaluate(() => {
      // A new live message arrives before the history response. It must not move
      // the message being read when older history is inserted above it.
      const b = activeBuf(), line = historyTest.line(501); b.lines.push(line); appendLine(line);
    });
    const before = await page.evaluate(() => historyTest.position());
    await page.evaluate(async () => {
      historyTest.reply({ body: Array.from({ length: 500 }, (_, i) => historyTest.line(i + 1)) });
      await historyTest.pending;
    });
    await page.waitForTimeout(100);
    const after = await page.evaluate(() => historyTest.position());
    assert.equal(after.id, before.id, 'loading older messages must preserve the visible message');
    assert.ok(Math.abs(after.offset - before.offset) <= 1, `message moved by ${after.offset - before.offset}px`);
    assert.equal(await page.evaluate(() => activeBuf().lines.at(-1).id), 501, 'keep live messages received during history loading');

    // Returning to the bottom during a slow fetch must keep following new messages.
    await page.evaluate(() => { historyTest.reset(); historyTest.pending = loadOlder(); });
    await page.waitForFunction(() => !!historyTest.reply);
    await page.evaluate(async () => {
      activeBuf().lastReadId = 350;
      scrollToBottom();
      historyTest.reply({ body: Array.from({ length: 500 }, (_, i) => historyTest.line(i + 1)) });
      await historyTest.pending;
    });
    assert.equal(await page.evaluate(() => S.pinned), true, 'stay pinned after a pending history request');
    assert.ok(await page.evaluate(() => { const box = document.querySelector('#msgs'); return box.scrollHeight - box.scrollTop - box.clientHeight < 2; }));

    // Expanding the render window must also preserve the visible message,
    // even when no network request is needed.
    await page.evaluate(() => {
      const b = historyTest.reset();
      b.lines = Array.from({ length: 1200 }, (_, i) => historyTest.line(i + 1));
      b.hasMore = false;
      renderMessages();
      document.querySelector('#msgs').scrollTop = 400;
      S.pinned = false;
    });
    await page.waitForTimeout(100);
    const cachedBefore = await page.evaluate(() => historyTest.position());
    await page.evaluate(() => loadOlder());
    await page.waitForTimeout(100);
    const cachedAfter = await page.evaluate(() => historyTest.position());
    assert.equal(cachedAfter.id, cachedBefore.id, 'expanding cached history must preserve the visible message');
    assert.ok(Math.abs(cachedAfter.offset - cachedBefore.offset) <= 1);
    assert.equal(await page.locator('.row[data-id]').first().evaluate(row => getComputedStyle(row).contentVisibility), 'visible', 'touch chat rows must use real message heights');
    // Redraws while following the bottom must not jump back to an old read marker.
    await page.evaluate(() => {
      request = () => Promise.resolve({ body: null });
      historyTest.gap = () => { const box = document.querySelector('#msgs'); return box.scrollHeight - box.scrollTop - box.clientHeight; };
      historyTest.frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // A reader who has scrolled past an old marker down to the latest message.
      historyTest.follow = (lastReadId = 350) => { const b = historyTest.reset(); b.lastReadId = lastReadId; scrollToBottom(); return b; };
      historyTest.hide = async id => {
        handleEvent({ event_name: 'buffer_line_data_changed', buffer_id: 'history-test', body: { ...historyTest.line(id), displayed: false } });
        await historyTest.frame();
      };
      historyTest.state = () => ({ pinned: S.pinned, bottom: historyTest.gap() < 2 });
    });
    const following = { pinned: true, bottom: true };
    {
      const state = await page.evaluate(async () => { historyTest.follow(); await historyTest.hide(499); return historyTest.state(); });
      assert.deepEqual(state, following, 'a changed line must not move a reader at the bottom');
    }
    {
      const result = await page.evaluate(() => {
        historyTest.follow();
        const original = renderMessages;
        let rebuilds = 0, mostRows = 0, lost = null;
        renderMessages = (...args) => { rebuilds++; return original(...args); };
        try {
          for (let id = 501; id <= 1400 && !lost; id++) {
            handleEvent({ event_name: 'buffer_line_added', buffer_id: 'history-test', body: historyTest.line(id) });
            mostRows = Math.max(mostRows, document.querySelectorAll('#msgs .row').length);
            if (!S.pinned || historyTest.gap() >= 2) lost = id;
          }
        } finally { renderMessages = original; }
        return { lost, rebuilds, mostRows, markers: document.querySelectorAll('#msgs .marker').length };
      });
      assert.equal(result.lost, null, `new line ${result.lost} moved a reader off the bottom`);
      assert.ok(result.mostRows <= 900, `DOM grew to ${result.mostRows} rows`);
      assert.ok(result.rebuilds >= 1 && result.rebuilds <= 3, `${result.rebuilds} full rebuilds for 900 lines`);
      assert.equal(result.markers, 0, 'no marker once it is outside the rendered window');
    }
    {
      const result = await page.evaluate(async () => {
        historyTest.follow(450);
        await historyTest.hide(499);
        return { ...historyTest.state(), before: document.querySelector('#msgs .marker')?.nextElementSibling.dataset.id };
      });
      assert.deepEqual(result, { ...following, before: '451' }, 'keep a marker that is inside the window');
    }
    {
      await page.evaluate(() => { historyTest.follow(); document.querySelector('#msgs').scrollTop = 400; S.pinned = false; });
      await page.waitForTimeout(100);
      const before = await page.evaluate(() => historyTest.position());
      await page.evaluate(() => historyTest.hide(499));
      const after = await page.evaluate(() => historyTest.position());
      assert.equal(after.id, before.id, 'a changed line must preserve the visible message');
      assert.ok(Math.abs(after.offset - before.offset) <= 1);
    }

    // Opening a buffer goes to the marker or to the latest message, as set.
    for (const openAtMarker of [true, false]) {
      for (const lazy of [false, true]) {
        const result = await page.evaluate(async ({ openAtMarker, lazy }) => {
          settings.openAtMarker = openAtMarker;
          const lines = Array.from({ length: 200 }, (_, i) => historyTest.line(i + 301));
          const b = makeBuffer({ id: 'open-test', number: 2, name: 'test.#open', short_name: '#open',
            type: 'formatted', local_variables: { plugin: 'test', type: 'channel' },
            last_read_line_id: 350, lines: lazy ? [lines[195], lines[199]] : lines });
          b.lazy = lazy;
          S.buffers.set(b.id, b); S.active = 'history-test';
          request = () => Promise.resolve({ body: { last_read_line_id: 350, lines } });
          activate(b.id);
          await b.loading;
          await historyTest.frame();
          const box = document.querySelector('#msgs'), marker = box.querySelector('.marker');
          const top = marker.getBoundingClientRect().top - box.getBoundingClientRect().top;
          return { ...historyTest.state(), rows: box.querySelectorAll('.row').length, markerInView: top >= 0 && top < box.clientHeight };
        }, { openAtMarker, lazy });
        assert.deepEqual(result, { pinned: !openAtMarker, bottom: !openAtMarker, rows: 200, markerInView: openAtMarker },
          `open ${lazy ? 'a lazy' : 'a loaded'} buffer with openAtMarker ${openAtMarker}`);
      }
    }
    await page.evaluate(() => { settings.openAtMarker = true; request = () => Promise.resolve({ body: null }); });
    {
      const states = await page.evaluate(() => {
        historyTest.follow();
        const states = [];
        for (const on of [false, true]) { settings.groupMessages = on; applySettings(); states.push(historyTest.state()); }
        return states;
      });
      assert.deepEqual(states, [following, following], 'changing a setting must keep a reader at the bottom');
    }
    {
      const state = await page.evaluate(() => {
        historyTest.follow();
        openSearch();
        document.querySelector('#searchInput').value = 'message';
        runSearch();
        scrollToBottom();
        closeSearch();
        return historyTest.state();
      });
      assert.deepEqual(state, following, 'closing a search must keep a reader at the bottom');
    }
    await checkReconnect(page);
    await checkRenderWindow(page);
    await checkHiddenTopRow(page);
    await checkSavedScrollback(page);

    // Check the desktop layout too, after it has had time to settle.
    {
      const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await desktop.route(/^https?:/, route => route.abort());
      await desktop.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
      const state = await desktop.evaluate(async () => {
        Object.assign(settings, { syncRead: false, syncCurrent: false, typing: false, media: false });
        const line = id => ({ id, date: '2026-11-27T10:00:00Z', prefix: `nick${id % 5}`,
          message: (`Message ${id}: varying lengths keep estimated heights from hiding scroll shifts. `).repeat(id % 4 + 1),
          tags: ['irc_privmsg', `nick_nick${id % 5}`] });
        const b = makeBuffer({ id: 'desktop-test', number: 1, name: 'test.#desktop', short_name: '#desktop',
          type: 'formatted', local_variables: { plugin: 'test', type: 'channel' },
          lines: Array.from({ length: 200 }, (_, i) => line(i + 301)) });
        b.lazy = false; b.lastReadId = 350;
        S.buffers.set(b.id, b); S.active = b.id; S.connected = true;
        showScreen('chat'); renderHeader(); renderMessages(); scrollToBottom();
        await new Promise(resolve => setTimeout(resolve, 200));
        handleEvent({ event_name: 'buffer_line_data_changed', buffer_id: b.id, body: { ...line(499), displayed: false } });
        await new Promise(resolve => setTimeout(resolve, 200));
        const box = document.querySelector('#msgs');
        return { pinned: S.pinned, bottom: box.scrollHeight - box.scrollTop - box.clientHeight < 2 };
      });
      assert.deepEqual(state, following, 'a redraw must keep a desktop reader at the bottom');
      await desktop.evaluate(async () => {
        const line = id => ({ id, date: '2026-11-27T10:00:00Z', prefix: `nick${id % 5}`,
          message: (`Message ${id}: varying lengths keep estimated heights from hiding scroll shifts. `).repeat(id % 4 + 1),
          tags: ['irc_privmsg', `nick_nick${id % 5}`] });
        const b = makeBuffer({ id: 'jump-test', number: 2, name: 'test.#jump', short_name: '#jump',
          type: 'formatted', local_variables: { plugin: 'test', type: 'channel' },
          last_read_line_id: 50, lines: Array.from({ length: 400 }, (_, i) => line(i + 1)) });
        b.lazy = false;
        S.buffers.set(b.id, b); S.connected = false;
        activate(b.id);
        await new Promise(resolve => setTimeout(resolve, 200));
      });
      await desktop.click('#jump');
      await desktop.waitForTimeout(200);
      const jumped = await desktop.evaluate(() => {
        const box = document.querySelector('#msgs');
        return { pinned: S.pinned, bottom: box.scrollHeight - box.scrollTop - box.clientHeight < 2 };
      });
      assert.deepEqual(jumped, following, 'jump to latest must reach the bottom on desktop');
      await checkReconnect(desktop);
      await checkRenderWindow(desktop);
      await checkHiddenTopRow(desktop);
      await checkLongLiveLines(desktop);
      assert.equal(await desktop.locator('#msgs .row[data-id]').first().evaluate(row => getComputedStyle(row).contentVisibility), 'visible', 'desktop chat rows must use real message heights');
      await desktop.close();
    }
    console.log(`History scrolling (${engine}): visible anchor, concurrent live messages, bottom-following, cached history, touch row heights, redraws past an old read marker, opening at the marker or latest, reconnects, and readers outside the render window passed.`);
  } finally { await browser.close(); }
}
for (const engine of Object.keys(ENGINES)) {
  run(engine).catch(error => { console.error(`${engine}:`, error.message); process.exitCode = 1; });
}
