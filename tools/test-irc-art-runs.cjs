#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.evaluate(() => {
      Object.assign(settings, { syncRead: false, syncCurrent: false, typing: false });
      S.buffers.set('1', makeBuffer({ id: '1', number: 1, name: 'irc.test.#room', short_name: '#room', type: 'formatted', notify: 'all',
        local_variables: { plugin: 'irc', server: 'test', type: 'channel', nick: 'sam' } }));
      for (const b of S.buffers.values()) b.lazy = false;
      S.active = '1'; S.connected = true; S.ws = {};
      showScreen('chat'); renderSidebar(); renderHeader(); renderComposer();
      window.nextId = 1; window.clock = Date.parse('2026-11-26T15:00:00+01:00');
      window.say = (nick, message, gapMs = 400) => {
        window.clock += gapMs;
        handleEvent({ event_name: 'buffer_line_added', buffer_id: '1', body: { id: window.nextId++, date: new Date(window.clock).toISOString(),
          prefix: nick, message, displayed: true, tags: ['irc_privmsg', 'nick_' + nick] } });
      };
    });
    const rows = () => page.evaluate(() => [...document.querySelectorAll('#msgs .row')].map(r => ({
      art: r.classList.contains('irc-art'), h: Math.round(r.getBoundingClientRect().height), text: r.querySelector('.tx').textContent })));
    const say = (nick, msg, gap) => page.evaluate(([n, m, g]) => say(n, m, g), [nick, msg, gap]);

    // Coloured art whose plain lines and blank line sit between block lines.
    for (const m of ['\x1b[31m▄▄▄▄\x1b[0m', '\x1b[32m/\\_/\\\x1b[0m', '', '\x1b[33m( o.o )\x1b[0m', '\x1b[31m▀▀▀▀\x1b[0m']) await say('ada', m);
    let r = await rows();
    assert.deepEqual(r.map(x => x.art), [true, true, true, true, true], 'plain and blank lines inside coloured art are art');
    assert.equal(new Set(r.map(x => x.h)).size, 1, 'every row of the art is the same height');
    assert.ok(r[2].h > 8, 'a blank line keeps its height');

    // Box drawing and braille count as art without any colour.
    for (const m of ['┌────┐', '│ hi │', '└────┘']) await say('boris', m);
    r = await rows();
    assert.deepEqual(r.slice(5).map(x => x.art), [true, true, true], 'box drawing is art');

    // Plain ASCII art in a burst of three or more lines.
    for (const m of ['  /\\_/\\  ', '( o.o )', '  > ^ <  ']) await say('chloe', m);
    r = await rows();
    assert.deepEqual(r.slice(8).map(x => x.art), [true, true, true], 'a burst of symbol lines is art');

    // Ordinary chat stays an ordinary row.
    for (const m of ['just a normal sentence here', 'another normal sentence follows it', 'and a third line of chat text']) await say('dmitri', m);
    r = await rows();
    assert.deepEqual(r.slice(11).map(x => x.art), [false, false, false], 'prose is not art');

    // A sentence before or after art stays a normal row.
    await say('esme', 'look at this one I made');
    await say('esme', '▄▄▄▄▄'); await say('esme', '\x1b[31m█▀▀▀█\x1b[0m');
    await say('esme', 'what do you all think of it');
    r = await rows();
    assert.deepEqual(r.slice(14).map(x => x.art), [false, true, true, false], 'prose around art stays a normal row');

    // Art that arrives slowly, and a pause ends the run.
    await say('farah', 'plain first line', 400);
    await say('farah', '▀▀▀▀', 400);
    r = await rows();
    assert.equal(r[r.length - 1].art, true);
    await say('farah', '▀▀▀▀', 5000);
    r = await rows();
    assert.equal(r[r.length - 1].art, true, 'a single art line on its own is still art');

    // Earlier rows restyle once a later line shows they were art.
    await say('gus', '  /\\_/\\  ', 10000);
    await say('gus', '( o.o )');
    let tail = await rows();
    assert.deepEqual(tail.slice(-2).map(x => x.art), [false, false], 'two plain lines are not yet art');
    await say('gus', '  > ^ <  ');
    tail = await rows();
    assert.deepEqual(tail.slice(-3).map(x => x.art), [true, true, true], 'the third line turns the whole burst into art');
    assert.equal(await page.locator('#msgs .row.irc-art').last().locator('.tx').evaluate(el => getComputedStyle(el).whiteSpace), 'pre');

    // Letter art: each letter is coloured like its own background, so only the colour shows.
    const cell = (c, n) => `\x1b[3${c};4${c}m${'TMIT'.repeat(n)}`;
    await say('scroll', cell(1, 8) + cell(4, 8) + '\x1b[0m', 10000);
    await say('scroll', cell(2, 16) + '\x1b[0m');
    r = await rows();
    assert.deepEqual(r.slice(-2).map(x => x.art), [true, true], 'letters coloured like their background are art');
    const hidden = await page.locator('#msgs .row.irc-art').last().locator('.tx span').first().evaluate(el => {
      const st = getComputedStyle(el); return [st.color, st.backgroundColor]; });
    assert.equal(hidden[0], hidden[1], 'the letters stay hidden, as in a terminal');
    await say('esme', '\x1b[43mhighlighted\x1b[0m is just one word in an ordinary sentence of chat text', 10000);
    r = await rows();
    assert.equal(r[r.length - 1].art, false, 'a single highlighted word is not art');

    // Narrow screens: one nick and time above each drawing, and only there.
    await page.evaluate(() => {
      window.send = (nick, message, gap = 400, extra = {}) => {
        window.clock += gap;
        handleEvent({ event_name: 'buffer_line_added', buffer_id: '1', body: { id: window.nextId++, date: new Date(window.clock).toISOString(),
          prefix: nick, message, displayed: true, tags: ['irc_privmsg', 'nick_' + nick], ...extra } });
      };
      window.reset = () => { activeBuf().lines = []; window.clock += 600000; renderMessages(); };
    });
    const BLOCK = ['▄▄▄▄', '█  █', '▀▀▀▀'], ASCII = ['  /\\_/\\  ', '( o.o )', '  > ^ <  '];
    const drawing = (nick, lines = BLOCK, gap = 400, extra = {}) => lines.map((m, i) => [nick, m, i ? gap : 10000, extra]);
    const shown = () => page.evaluate(() => [...document.querySelectorAll('#msgs .row')].map(r => {
      const visible = s => getComputedStyle(r.querySelector(s)).display !== 'none' && !!r.querySelector(s).textContent;
      const box = r.getBoundingClientRect();
      return { id: r.dataset.id, cls: [...r.classList].filter(c => c !== 'hit').sort().join(' '), art: r.classList.contains('irc-art'),
        nick: visible('.pf') ? r.querySelector('.pf').textContent : '', time: visible('.ts'), top: box.top, bottom: box.bottom };
    }));
    // Each scenario lists its sends and the indexes of rows that open a drawing.
    const scenarios = {
      'two drawings in a row': [[...drawing('ada'), ...drawing('boris')], [[0, 'ada'], [3, 'boris']]],
      'plain ASCII restyled on its third line': [drawing('chloe', ASCII), [[0, 'chloe']]],
      'prose, then art from the same nick': [[['dmitri', 'look at this one I made', 10000], ...drawing('dmitri').map(a => [a[0], a[1], 400])], null],
      'prose after art': [[...drawing('esme'), ['esme', 'what do you all think of it', 5000]], [[0, 'esme']]],
      'slow drawing': [drawing('farah', BLOCK, 10000), [[0, 'farah']]],
      'long drawing': [drawing('gus', Array(75).fill('▄▄▄▄')), [[0, 'gus']]],
      'long plain drawing': [drawing('gus', Array(75).fill('( o.o )')), [[0, 'gus']]],
      'drawing pushed to the edge of the live window': [[...drawing('hana', ASCII),
        ...Array.from({ length: 58 }, (_, i) => ['ivan', 'an ordinary line of chat', i ? 400 : 10000])], [[0, 'hana']]],
      'art sent as notices': [drawing('jo', BLOCK, 400, { tags: ['irc_notice', 'nick_jo'] }), [[0, 'jo']]],
      'plain notices': [drawing('jo', ASCII, 400, { tags: ['irc_notice', 'nick_jo'] }), [[0, 'jo']]],
      'hidden line inside a drawing': [[...drawing('kim').slice(0, 2), ['lee', 'filtered', 100, { displayed: false }], ['kim', '▀▀▀▀', 100]], [[0, 'kim']]],
      'midnight': [[['mo', '▄▄▄▄', 10000], ['mo', '▀▀▀▀', 120000]], [[0, 'mo'], [1, 'mo']]],
    };
    await page.setViewportSize({ width: 390, height: 800 });
    for (const grouped of [true, false]) {
      await page.evaluate(g => { settings.groupMessages = g; }, grouped);
      for (const [name, [sends, starts]] of Object.entries(scenarios)) {
        const label = `${name}, grouping ${grouped ? 'on' : 'off'}`;
        await page.evaluate(([s, midnight]) => {
          reset();
          if (midnight) window.clock = new Date(2026, 10, 27, 23, 58, 30).getTime();
          for (const a of s) send(...a);
        }, [sends, name === 'midnight']);
        const live = await shown();
        // Art after the same nick's prose is grouped under that header when grouping is on.
        const want = starts || (grouped ? [] : [[1, 'dmitri']]);
        const headers = live.map((x, i) => x.art && (x.nick || x.time) ? [i, x.nick] : null).filter(Boolean);
        assert.deepEqual(headers, want, `${label}: one header per drawing`);
        assert.ok(live.every((x, i) => !x.art || !x.nick === !x.time), `${label}: nick and time appear together`);
        for (let i = 1; i < live.length; i++) {
          if (live[i].art && live[i - 1].art && !want.some(([at]) => at === i)) {
            assert.ok(Math.abs(live[i].top - live[i - 1].bottom) < .1, `${label}: no gap above row ${i}`);
          }
        }
        await page.evaluate(() => renderMessages());
        const full = await shown();
        assert.deepEqual(live.map(x => [x.id, x.cls]), full.map(x => [x.id, x.cls]), `${label}: live rows match a full render`);
      }
    }

    // Wide screens keep the nick and time columns as they were.
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.evaluate(() => { settings.groupMessages = false; reset(); });
    for (const m of BLOCK) await say('ada', m);
    const wide = await page.evaluate(() => [...document.querySelectorAll('#msgs .row.irc-art')].map(r => ['.pf', '.ts'].map(s => {
      const st = getComputedStyle(r.querySelector(s)); return [st.display, st.lineHeight, st.fontSize, r.querySelector(s).getBoundingClientRect().x]; })
      .concat(Math.round(r.getBoundingClientRect().height), getComputedStyle(r).marginTop)));
    assert.deepEqual(wide[0], wide[1], 'the first art row looks like the others on a wide screen');

    assert.deepEqual(errors, []);
    console.log('IRC art: ok');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
