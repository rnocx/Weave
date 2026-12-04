'use strict';
const assert = require('node:assert/strict');

module.exports = async function checkFreeBufferEvents(page) {
  await page.evaluate(() => {
    closeSearch({ render: false }); S.buffers.clear(); S.quitting = false;
    const b = makeBuffer({ id: 'free-events', number: 1, name: 'script.scripts', short_name: 'scripts', type: 'free',
      title: 'Scripts: 3/3 | Filter: *', local_variables: { plugin: 'script', type: 'script' },
      lines_count: 3, lines_filtered: 0, lines: [
        { id: 0, y: 0, message: 'first.py' }, { id: 1, y: 1, message: 'middle.py' },
        { id: '9007199254740993', y: 2, message: 'last.py' },
      ] });
    S.buffers.set(b.id, b); S.active = b.id;
    b.scriptSelY = 2;
    showScreen('chat'); renderHeader(); renderMessages(); renderSidebar();
    window.freeEvent = (name, body, buffer = 'free-events') => handleEvent({ event_name: name, buffer_id: buffer, body_type: 'line', body });
  });
  assert.equal(await page.locator('#msgs .row.free').count(), 3);
  assert.equal(await page.locator('#scriptSelection').textContent(), 'Script 3 of 3');
  // Match by id, even if the body contains another row's y. Large IDs stay strings.
  await page.evaluate(() => freeEvent('buffer_line_removed', { id: '9007199254740993', y: 0 }));
  await page.waitForFunction(() => document.querySelectorAll('#msgs .row.free').length === 2);
  assert.deepEqual(await page.evaluate(() => ({ ids: activeBuf().lines.map(l => l.id), fetched: activeBuf().fetched,
    count: activeBuf().linesCount, filtered: activeBuf().linesFiltered, selected: activeBuf().scriptSelY })),
  { ids: [0, 1], fetched: 2, count: 2, filtered: 0, selected: null });
  assert.equal(await page.locator('#scriptSelection').textContent(), 'Select a script');
  assert.doesNotMatch(await page.locator('#msgs').textContent(), /last\.py/);
  // Duplicate, unknown, malformed and formatted-buffer removals have no effects.
  await page.evaluate(() => {
    freeEvent('buffer_line_removed', { id: '9007199254740993', y: 1 });
    freeEvent('buffer_line_removed', { id: 99, y: 1 });
    freeEvent('buffer_line_removed', { y: 1 });
    freeEvent('buffer_line_removed', null);
    freeEvent('buffer_line_removed', { id: 0 }, 'missing');
    const b = makeBuffer({ id: 'chat-events', number: 2, name: 'core.weechat', type: 'formatted',
      local_variables: { plugin: 'core' }, lines: [{ id: 0, message: 'chat' }] });
    S.buffers.set(b.id, b);
    freeEvent('buffer_line_removed', { id: 0 }, b.id);
  });
  assert.deepEqual(await page.evaluate(() => [activeBuf().lines.length, activeBuf().linesCount, S.buffers.get('chat-events').lines.length]), [2, 2, 1]);
  // An interior row is cleared in place, preserving its position and count.
  await page.evaluate(() => freeEvent('buffer_line_data_changed', { id: 0, y: 0, message: '' }));
  await page.waitForFunction(() => !document.querySelector('#msgs .row.free[data-y="0"]').textContent.trim());
  assert.deepEqual(await page.evaluate(() => [activeBuf().lines.map(l => l.y), activeBuf().linesCount]), [[0, 1], 2]);
  // Numeric and string spellings of the same ID identify one removed row.
  await page.evaluate(() => freeEvent('buffer_line_removed', { id: '1', y: 1 }));
  await page.waitForFunction(() => document.querySelectorAll('#msgs .row.free').length === 1);
  // Reusing a row position adds one row; a replacement at that y adds none.
  await page.evaluate(() => {
    freeEvent('buffer_line_added', { id: 1, y: 1, message: 'replacement.py' });
    freeEvent('buffer_line_added', { id: 1, y: 1, message: 'updated.py' });
  });
  await page.waitForFunction(() => document.querySelector('#msgs').textContent.includes('updated.py'));
  assert.deepEqual(await page.evaluate(() => [activeBuf().lines.length, activeBuf().linesCount, activeBuf().fetched]), [2, 2, 2]);
  // Inactive buffers update without changing the displayed buffer.
  await page.evaluate(() => { S.active = null; freeEvent('buffer_line_removed', { id: 1 }); });
  assert.equal(await page.evaluate(() => S.buffers.get('free-events').lines.length), 1);
  assert.equal(await page.locator('#msgs .row.free').count(), 2);
  await page.evaluate(() => {
    S.active = 'free-events'; renderMessages();
    const b = activeBuf(); b.lv = { plugin: 'fset' }; S.fsetSelY = 0;
    freeEvent('buffer_line_removed', { id: 0 });
  });
  await page.waitForFunction(() => document.querySelectorAll('#msgs .row.free').length === 0);
  assert.deepEqual(await page.evaluate(() => [activeBuf().linesCount, activeBuf().fetched, S.fsetSelY]), [0, 0, null]);

  // Relay list/raw events carry metadata only. Unknown events remain harmless.
  await page.evaluate(() => {
    for (const [id, name] of [['relay-list', 'relay.relay.list'], ['relay-raw', 'relay.relay_raw']]) {
      handleEvent({ event_name: 'buffer_opened', buffer_id: id, body: { id, number: 3, name, short_name: name,
        type: 'free', local_variables: { plugin: 'relay' }, lines: [], lines_count: 0 } });
      handleEvent({ event_name: 'buffer_title_changed', buffer_id: id, body: { id, title: 'Relay metadata updated' } });
    }
    handleEvent({ event_name: 'future_relay_event', buffer_id: 'relay-list', body: {} });
    handleEvent({ event_name: 'buffer_closed', buffer_id: -1 });
  });
  assert.deepEqual(await page.evaluate(() => ['relay-list', 'relay-raw'].map(id => {
    const b = S.buffers.get(id); return [b.lines.length, b.lazy, b.title];
  })), [[0, false, 'Relay metadata updated'], [0, false, 'Relay metadata updated']]);
  await page.evaluate(() => handleEvent({ event_name: 'buffer_closed', buffer_id: 'relay-raw' }));
  assert.equal(await page.evaluate(() => S.buffers.has('relay-raw')), false);
};
