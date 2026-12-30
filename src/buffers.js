/* ─── Buffers ──────────────────────────────────────────────────────────── */
function makeBuffer(raw, prev) {
  const id = String(raw.id);
  const b = {
    id, lines: [], nicks: new Map(), nickNames: null, nicksLoaded: false, unread: 0, mentions: 0,
    notify: null, notifyDirect: false, activityCounts: [0, 0, 0, 0],
    lastReadId: null, firstLineUnread: false, linesCount: null, linesFiltered: null,
    draft: '', filterBusy: false, filterEnabled: null, filterReadPromise: null, filterRefreshNeeded: false, filterRefreshPromise: null,
    fetched: 0, hasMore: false, loadingMore: false, renderCount: RENDER_WINDOW, renderStart: 0,
    lazy: true, loading: null, openAtEnd: false, savedAnchor: null, savedNewCount: 0,
  };
  updateBufferFields(b, raw);
  if (Array.isArray(raw.lines)) {
    b.lines = raw.lines;
    b.fetched = raw.lines.length;
  }
  // Free-content buffers (fset, script…) always arrive complete.
  if (b.type === 'free') b.lazy = false;
  if (raw.nicklist_root) { collectNicks(raw.nicklist_root, b.nicks); b.nicksLoaded = true; }
  if (!b.nicklist) b.nicksLoaded = true;
  updateReadMarker(b, raw);
  b.draft = drafts[b.name] || '';
  if (prev) {
    b.draft = prev.draft;
    b.savedAnchor = prev.savedAnchor || null;
    b.savedNewCount = prev.savedNewCount || 0;
    if (raw.last_read_line_id === undefined && raw.first_line_not_read === undefined) {
      b.lastReadId = prev.lastReadId; b.firstLineUnread = prev.firstLineUnread;
    }
  }
  return b;
}

function clearSavedAnchor(b) {
  if (!b) return;
  b.savedAnchor = null;
  b.savedNewCount = 0;
}

function validSavedAnchor(b) {
  const a = b?.savedAnchor;
  if (!a || b.type === 'free') return null;
  return b.lines.some(l => String(l.id) === a.id && shownLine(b, l)) ? a : null;
}

function advanceReadMarker(b) {
  const last = b?.lines[b.lines.length - 1];
  if (last) { b.lastReadId = last.id; b.firstLineUnread = false; }
  return last;
}

function catchUpBuffer(b) {
  if (!b) return;
  const hadUnread = !!(b.savedAnchor || b.unread || b.mentions);
  clearSavedAnchor(b);
  if (hadUnread) {
    markRead(b);
    advanceReadMarker(b);
    renderSidebar();
    updateTitle();
    if (settings.syncRead && S.connected) { sendInput(b, '/buffer set hotlist -1'); sendInput(b, '/buffer set unread'); }
  }
}

function updateBufferFields(b, raw) {
  for (const k of ['name', 'short_name', 'number', 'type', 'hidden', 'title', 'modes', 'nicklist', 'input_multiline', 'local_variables', 'keys']) {
    if (raw[k] !== undefined) b[k] = raw[k];
  }
  b.lv = b.local_variables || {};
  if (Object.hasOwn(NOTIFY_LEVELS, raw.notify)) {
    b.notifyDirect = true;
    applyNotifyLevel(b, raw.notify);
  } else if (!b.notifyDirect && raw.local_variables?.weave_notify_state) {
    const match = raw.local_variables.weave_notify_state.match(/^[a-z0-9]+:([0-3])$/);
    if (match) applyNotifyLevel(b, ['none', 'highlight', 'message', 'all'][+match[1]]);
  }
  if (Number.isInteger(raw.lines_count) && raw.lines_count >= 0) b.linesCount = raw.lines_count;
  if (Number.isInteger(raw.lines_filtered) && raw.lines_filtered >= 0) b.linesFiltered = raw.lines_filtered;
}

function updateReadMarker(b, raw) {
  if (raw.last_read_line_id !== undefined) b.lastReadId = raw.last_read_line_id >= 0 ? Number(raw.last_read_line_id) : null;
  if (raw.first_line_not_read !== undefined) b.firstLineUnread = raw.first_line_not_read === true && b.lastReadId == null;
}

// The count fields identify relays with filtered history requests. Early 0.7.0
// development builds lack them, so the API version alone is not sufficient.
function filteredHistory(b) { return b.linesCount != null && b.linesFiltered != null; }
function historyCount(b, lines) { return filteredHistory(b) ? lines.filter(l => l.displayed !== false).length : lines.length; }
function historyFilterParam(b) { return filteredHistory(b) && b.type !== 'free' ? '&filtered=between' : ''; }
function hasOlderHistory(b, got, requested, visibleCount = filteredHistory(b)) {
  const count = lines => visibleCount ? lines.filter(l => l.displayed !== false).length : lines.length;
  if (count(got) < requested) return false; // Also handles server history pruning.
  if (b.linesCount == null) return true;
  return count(b.lines) < b.linesCount - (visibleCount ? b.linesFiltered : 0);
}

function collectNicks(group, map) {
  if (!group) return;
  for (const n of group.nicks || []) map.set(String(n.id), n);
  for (const g of group.groups || []) collectNicks(g, map);
}

// Load a buffer's real history and member list the first time it's opened.
// Lines that arrived through sync in the meantime are kept.
function ensureLoaded(b) {
  if (!b.lazy) return Promise.resolve();
  if (b.loading) return b.loading;
  const visibleCount = filteredHistory(b);
  b.loading = request('GET', `/api/buffers/${b.id}?lines=-${INIT_LINES}&nicks=true&colors=ansi${historyFilterParam(b)}`).then(r => {
    const raw = r.body;
    if (!raw || S.buffers.get(b.id) !== b) return;
    updateBufferFields(b, raw);
    updateReadMarker(b, raw);
    const got = Array.isArray(raw.lines) ? raw.lines : [];
    const newest = got.length ? got[got.length - 1].id : -1;
    b.lines = got.concat(b.lines.filter(l => l.id > newest));
    b.fetched = INIT_LINES;
    b.hasMore = hasOlderHistory(b, got, INIT_LINES, visibleCount);
    b.nicks = new Map();
    b.nickNames = null;
    if (raw.nicklist_root) collectNicks(raw.nicklist_root, b.nicks);
    b.nicksLoaded = true;
    b.lazy = false;
    if (b.filterRefreshNeeded) refreshBufferFilterHistory(b).catch(() => {});
    if (b.id === S.active) {
      refreshSearchHits(b);
      const hadSaved = !!b.savedAnchor;
      const saved = validSavedAnchor(b);
      if (hadSaved && !saved) clearSavedAnchor(b);
      const anchor = saved || captureScrollAnchor();
      renderMessages({ follow: !anchor && b.openAtEnd, anchor });
      if (anchor) {
        restoreScrollAnchor(anchor);
        if (saved) { S.newCount = b.savedNewCount || 0; updateJump(); }
      } else if (hadSaved && S.pinned && b.type !== 'free') {
        catchUpBuffer(b);
      }
      renderNicklist();
      renderHeader();
    }
  }).catch(() => {}).finally(() => { b.loading = null; });
  return b.loading;
}

function onBuffersLoaded(list) {
  const prevByName = new Map([...S.buffers.values()].map(b => [b.name, b]));
  const prevActiveBuf = S.active && S.buffers.get(S.active);
  const prevActive = prevActiveBuf?.name;
  const hadPendingSaved = !!(prevActiveBuf?.lazy && prevActiveBuf?.savedAnchor);
  const wasAtBottom = !!prevActive && S.pinned && !hadPendingSaved;
  if (prevActiveBuf && !wasAtBottom && !hadPendingSaved && prevActiveBuf.type !== 'free') {
    const anchor = captureScrollAnchor();
    if (anchor) {
      prevActiveBuf.savedAnchor = anchor;
      prevActiveBuf.savedNewCount = S.newCount;
    }
  }
  S.buffers.clear();
  for (const raw of list) {
    const b = makeBuffer(raw, prevByName.get(raw.name));
    S.buffers.set(b.id, b);
  }
  showScreen('chat');
  const wanted = prevActive || store.get('lastBuffer', null);
  const target = [...S.buffers.values()].find(b => b.name === wanted)
    || [...S.buffers.values()].find(b => b.lv.type === 'channel')
    || S.buffers.values().next().value;
  S.active = null;
  renderSidebar();
  if (target) activate(target.id, { force: true, follow: wasAtBottom && target.name === prevActive });
  else renderEmpty();
  // After a WeeChat restart the previous buffer may only reappear once IRC
  // rejoins — go back to it then, unless the user has moved on.
  S.restore = wanted && target?.name !== wanted ? { name: wanted, from: S.active, until: Date.now() + 60000 } : null;
  refreshNotifyLevels();
}

function applyHotlist(list) {
  for (const b of S.buffers.values()) b.activityCounts = [0, 0, 0, 0];
  for (const h of list) {
    const b = S.buffers.get(String(h.buffer_id));
    if (!b || b.id === S.active) continue;
    b.activityCounts = Array.from({ length: 4 }, (_, i) => h.count?.[i] || 0);
  }
  for (const b of S.buffers.values()) updateActivityCounts(b);
  renderSidebar();
  updateTitle();
}

// The relay sends no event when WeeChat's hotlist changes, so poll it while a
// buffer has unread messages. Counts only go down here: a reply that predates
// our own read commands must not make a buffer unread again. Hidden tabs skip
// the poll to save battery and catch up when they become visible.
let hotlistRead = null;
async function syncHotlist() {
  const ws = S.ws;
  const unread = b => b.activityCounts.some(n => n > 0);
  if (document.hidden || !settings.syncRead || !S.connected || S.quitting || hotlistRead === ws || ![...S.buffers.values()].some(unread)) return;
  hotlistRead = ws;
  try {
    const list = (await request('GET', '/api/hotlist')).body || [];
    if (ws !== S.ws || !S.connected || S.quitting || !settings.syncRead) return;
    const total = counts => counts.reduce((sum, n) => sum + n, 0);
    const remote = new Map(list.map(h => [String(h.buffer_id), Array.from({ length: 4 }, (_, i) => h.count?.[i] || 0)]));
    let changed = false;
    for (const b of S.buffers.values()) {
      if (!unread(b)) continue;
      if (b.id === S.active && (!S.pinned || b.savedAnchor) && b.type !== 'free') continue;
      const counts = remote.get(b.id) || [0, 0, 0, 0];
      // Compare totals, since WeeChat can file a message under a lower level.
      if (total(counts) >= total(b.activityCounts)) continue;
      changed = true;
      if (total(counts)) { b.activityCounts = counts; updateActivityCounts(b); }
      else markRead(b);
    }
    if (changed) { renderSidebar(); updateTitle(); }
  } catch { /* The next poll tries again. */ }
  finally { if (hotlistRead === ws) hotlistRead = null; }
}

function updateActivityCounts(b) {
  const lvl = notifyLevel(b), counts = b.activityCounts;
  if (lvl != null) {
    const minimum = { none: 4, highlight: 2, message: 1, all: 0 }[lvl];
    for (let i = 0; i < minimum; i++) counts[i] = 0;
  }
  b.unread = lvl == null ? 0 : counts.reduce((sum, n) => sum + n, 0);
  b.mentions = lvl == null ? 0 : counts[2] + counts[3];
}

function applyNotifyLevel(b, lvl) {
  if (b.notify === lvl) return;
  b.notify = lvl;
  updateActivityCounts(b);
  if (lvl === 'none') closeNotifications(b);
}

// Before WeeChat 5.0 buffer JSON has no notify field or change event. Read
// the real hdata value through /eval, without printing into any buffer. One
// snapshot command covers all buffers; repeat on the existing refresh timer.
let notifyRead = null;
async function refreshNotifyLevels(force = false) {
  if (!S.connected || ![...S.buffers.values()].some(b => !b.notifyDirect)) return;
  if (notifyRead) {
    await notifyRead;
    if (force) return refreshNotifyLevels();
    return;
  }
  const ws = S.ws, core = S.buffers.values().next().value;
  const token = Date.now().toString(36) + Math.random().toString(36).slice(2);
  const read = (async () => {
    try {
      await request('POST', '/api/input', { buffer_name: core.name,
        command: '/allbuf /eval /buffer set localvar_set_weave_notify_state ' + token + ':${buffer.notify}' });
      await new Promise(resolve => setTimeout(resolve, 50));
      if (ws !== S.ws || !S.connected) return;
      const r = await request('GET', '/api/buffers?lines=0&nicks=false');
      if (ws !== S.ws || !S.connected) return;
      for (const raw of r.body || []) {
        const b = S.buffers.get(String(raw.id));
        if (!b || b.notifyDirect) continue;
        const value = raw.local_variables?.weave_notify_state;
        if (value?.startsWith(token + ':') && /^[0-3]$/.test(value.slice(token.length + 1))) {
          applyNotifyLevel(b, ['none', 'highlight', 'message', 'all'][+value.slice(token.length + 1)]);
        }
      }
      renderSidebar(); updateTitle();
    } catch { /* Leave unknown values unknown; retry on the next refresh. */ }
  })();
  notifyRead = read;
  try { await read; } finally { if (notifyRead === read) notifyRead = null; }
}

function isVisibleLine(b, l) {
  if (l.displayed === false) return false;
  const tags = l.tags || [];
  if (settings.hideJoins && tags.some(t => t === 'irc_join' || t === 'irc_part' || t === 'irc_quit')) return false;
  return true;
}

// Show the relay's option value, never a browser preference or optimistic toggle.
function renderSmartFilterControls() {
  const on = S.smartFilter === true;
  const disabled = !S.connected || S.smartFilterBusy || S.smartFilter == null;
  const title = !S.connected ? 'Connect to WeeChat to change irc.look.smart_filter' :
    S.smartFilterBusy ? 'Updating WeeChat smart filter…' :
    S.smartFilter == null ? 'WeeChat smart filter is unavailable' :
    `WeeChat smart filter ${on ? 'on' : 'off'} — click to ${on ? 'disable' : 'enable'} for all buffers`;
  const input = $('#smartFilterSetting') || $('[data-setting=smartFilter]');
  if (input) {
    input.checked = on;
    input.indeterminate = S.smartFilter == null;
    input.disabled = disabled;
    input.title = title;
  }
  renderBufferFilterControl();
}

function renderBufferFilterControl() {
  const button = $('#btnFilter'), b = activeBuf();
  const on = b?.filterEnabled === true;
  button.innerHTML = ico(on ? 'eyeOff' : 'eye');
  button.classList.toggle('on', on);
  if (b?.filterEnabled == null) button.removeAttribute('aria-pressed');
  else button.setAttribute('aria-pressed', String(on));
  button.disabled = !S.connected || !b || !!b.filterBusy;
  button.title = b?.filterBusy ? 'Updating WeeChat buffer filters…' :
    b?.filterEnabled == null ? 'Toggle all WeeChat filters in this buffer (state unavailable)' :
    on ? 'WeeChat filters on in this buffer — click to show filtered messages' :
    'WeeChat filters off in this buffer — click to enable filters';
}

// 4.10.5 omits buffer.filter from its JSON. Snapshot the real value into a
// private local variable without printing query results into the core buffer.
function readBufferFilterState(b) {
  if (!S.connected || !b || b.type === 'free' || b.lv.plugin !== 'irc') return Promise.resolve(null);
  if (b.filterReadPromise) return b.filterReadPromise;
  const ws = S.ws, token = Date.now().toString(36) + Math.random().toString(36).slice(2);
  b.filterReadPromise = (async () => {
    try {
      await request('POST', '/api/input', { buffer_name: b.name,
        command: '/eval /buffer set localvar_set_weave_filter_state ' + token + ':${buffer.filter}' });
      await new Promise(resolve => setTimeout(resolve, 50));
      if (ws !== S.ws || !S.connected || S.buffers.get(b.id) !== b) return null;
      const response = await request('GET', `/api/buffers/${b.id}?lines=0&nicks=false`);
      if (ws !== S.ws || !S.connected || S.buffers.get(b.id) !== b) return null;
      const value = response.body?.local_variables?.weave_filter_state;
      const enabled = value === token + ':1' ? true : value === token + ':0' ? false : null;
      if (enabled != null && b.filterEnabled != null && enabled !== b.filterEnabled) b.filterRefreshNeeded = true;
      b.filterEnabled = enabled;
      if (b.filterRefreshNeeded && !b.filterBusy) await refreshBufferFilterHistory(b).catch(() => {});
      return b.filterEnabled;
    } catch {
      if (ws === S.ws && S.buffers.get(b.id) === b) b.filterEnabled = null;
      return null;
    } finally {
      b.filterReadPromise = null;
      renderBufferFilterControl();
    }
  })();
  return b.filterReadPromise;
}

function refreshBufferFilterHistory(b) {
  if (b.filterRefreshPromise) return b.filterRefreshPromise;
  const ws = S.ws;
  b.filterRefreshNeeded = true;
  b.filterRefreshPromise = (async () => {
    do {
      b.filterRefreshNeeded = false;
      const want = Math.max(INIT_LINES, b.lines.length);
      // Include every raw line in the cached range, even if most are hidden.
      const response = await request('GET', `/api/buffers/${b.id}/lines?lines=-${want}&colors=ansi`);
      if (ws !== S.ws || !S.connected || S.buffers.get(b.id) !== b) return;
      if (!Array.isArray(response.body)) throw new Error('Invalid history response');
      const fresh = new Map(response.body.map(line => [line.id, line]));
      // Keep messages received or fetched while the refresh was pending.
      b.lines = b.lines.map(line => fresh.get(line.id) || line);
      if (filteredHistory(b)) b.hasMore = historyCount(b, b.lines) < b.linesCount - b.linesFiltered;
      if (b.id === S.active) {
        refreshSearchHits(b);
        rerenderKeepingPosition();
        if (S.search) updateSearchUI();
      }
    } while (b.filterRefreshNeeded);
  })().catch(error => { b.filterRefreshNeeded = true; throw error; })
    .finally(() => { b.filterRefreshPromise = null; });
  return b.filterRefreshPromise;
}

function refreshFilterState() {
  if (!S.connected) return;
  refreshNotifyLevels();
  if (document.hidden) return;
  readNickStyle().catch(() => {});
  if (S.smartFilterLegacy && !S.smartFilterBusy) readSmartFilter().catch(() => {});
  const b = activeBuf();
  if (b?.filterRefreshNeeded && !b.filterBusy) refreshBufferFilterHistory(b).catch(() => {});
  if (b && !b.filterBusy) readBufferFilterState(b);
}

async function toggleBufferFilters() {
  const b = activeBuf(), ws = S.ws;
  if (!b || !S.connected || b.filterBusy) return;
  b.filterBusy = true;
  renderBufferFilterControl();
  try {
    if (b.filterReadPromise) await b.filterReadPromise;
    if (ws !== S.ws || !S.connected || S.buffers.get(b.id) !== b) return;
    await request('POST', '/api/input', { buffer_name: b.name, command: '/filter toggle @' });
    // /api/input can reply before the deferred command runs. Filtering does
    // not emit line-update events on 4.10.5, so reload the display flags.
    await new Promise(resolve => setTimeout(resolve, 50));
    if (ws !== S.ws || !S.connected || S.buffers.get(b.id) !== b) return;
    await Promise.all([refreshBufferFilterHistory(b), readBufferFilterState(b)]);
  } catch (error) {
    if (ws === S.ws && S.connected) toast('Could not toggle WeeChat buffer filters: ' + error.message, { error: true });
  } finally {
    b.filterBusy = false;
    renderBufferFilterControl();
  }
}

function resetSmartFilter() {
  clearInterval(S.smartFilterTimer);
  S.smartFilterTimer = null;
  S.smartFilterLegacy = false;
  S.smartFilterRead++;
  S.smartFilter = null;
  S.smartFilterBusy = false;
  renderSmartFilterControls();
}

async function readSmartFilter() {
  if (!S.connected) return null;
  const id = ++S.smartFilterRead, ws = S.ws;
  try {
    let value;
    if (!S.smartFilterLegacy) {
      try {
        const response = await request('GET', '/api/options/irc.look.smart_filter');
        value = response.body?.value;
      } catch (error) {
        if (ws !== S.ws || !S.connected || id !== S.smartFilterRead) return S.smartFilter;
        if (error.msg?.code !== 404) throw error;
        S.smartFilterLegacy = true;
      }
    }
    if (S.smartFilterLegacy) {
      const b = activeBuf() || S.buffers.values().next().value;
      if (!b) return null;
      // WeeChat puts a boolean option's current value first in /set completion.
      // Unlike executing /set with no value, this produces no core-buffer output.
      const command = '/set irc.look.smart_filter ';
      const response = await request('POST', '/api/completion', { buffer_name: b.name, command, position: command.length });
      const current = response.body?.list?.[0];
      value = current === 'on' ? true : current === 'off' ? false : null;
    }
    if (ws !== S.ws || !S.connected || id !== S.smartFilterRead) return S.smartFilter;
    if (typeof value !== 'boolean') throw new Error('Invalid smart-filter option value');
    S.smartFilter = value;
    renderSmartFilterControls();
    return S.smartFilter;
  } catch (error) {
    if (ws === S.ws && id === S.smartFilterRead) { S.smartFilter = null; renderSmartFilterControls(); }
    throw error;
  }
}

async function setSmartFilter(value) {
  if (!S.connected || S.smartFilterBusy || S.smartFilter == null) return;
  const b = activeBuf(), ws = S.ws;
  if (!b) return;
  S.smartFilterBusy = true;
  renderSmartFilterControls();
  try {
    await request('POST', '/api/input', { buffer_name: b.name, command: '/set irc.look.smart_filter ' + (value ? 'on' : 'off') });
    if (ws !== S.ws || !S.connected) return;
    let actual;
    // The relay may acknowledge /api/input before its delayed command runs.
    for (let attempt = 0; attempt < 5; attempt++) {
      actual = await readSmartFilter();
      if (actual === value || ws !== S.ws || !S.connected) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (ws !== S.ws || !S.connected) return;
    if (actual !== value) throw new Error('WeeChat did not change irc.look.smart_filter; check relay command permissions');
  } catch (error) {
    if (ws === S.ws && S.connected) toast('Could not change WeeChat smart filter: ' + error.message, { error: true });
  } finally {
    if (ws === S.ws) { S.smartFilterBusy = false; renderSmartFilterControls(); }
  }
}

function handleEvent(msg) {
  // Once WeeChat announces /quit it tears everything down; keep the last good
  // view until we reconnect and reload.
  if (S.quitting) return;
  const bid = msg.buffer_id != null ? String(msg.buffer_id) : null;
  const body = msg.body;
  switch (msg.event_name) {
    case 'input_prompt_changed': {
      const b = S.buffers.get(bid);
      if (ircServer(b) === ircServer(activeBuf())) readOperatorStatus(b);
      break;
    }
    case 'option_changed': case 'option_removed': {
      if (NICK_STYLE_OPTIONS.includes(body?.name) || body?.name?.startsWith('weechat.palette.')) {
        NICK_STYLE.epoch++; NICK_STYLE.dirty = true;
        readNickStyle().catch(() => {});
        break;
      }
      if (body?.name !== 'irc.look.smart_filter') break;
      S.smartFilterRead++;
      S.smartFilter = msg.event_name === 'option_changed' && typeof body.value === 'boolean' ? body.value : null;
      renderSmartFilterControls();
      break;
    }
    case 'buffer_opened': {
      if (!body) return;
      const b = makeBuffer(body);
      S.buffers.set(b.id, b);
      refreshNotifyLevels(true);
      renderSidebar();
      maybeAutoSwitch(b);
      if (!S.active) activate(b.id);
      break;
    }
    case 'buffer_closed': {
      const b = S.buffers.get(bid);
      if (!b) return;
      const order = sidebarOrder();
      const idx = order.findIndex(x => x.id === bid);
      S.buffers.delete(bid);
      if (S.active === bid) {
        const next = order[idx - 1] || order[idx + 1];
        S.active = null;
        if (next && next.id !== bid) activate(next.id); else renderEmpty();
      }
      renderSidebar();
      updateTitle();
      break;
    }
    case 'buffer_type_changed': case 'buffer_moved': case 'buffer_merged': case 'buffer_unmerged':
    case 'buffer_hidden': case 'buffer_unhidden': case 'buffer_renamed': case 'buffer_title_changed':
    case 'buffer_localvar_added': case 'buffer_localvar_changed': case 'buffer_localvar_removed':
    case 'buffer_time_for_each_line_changed': case 'buffer_prefix_for_each_line_changed':
    case 'buffer_notify_changed': {
      const b = S.buffers.get(bid || String(body?.id));
      if (!b || !body) return;
      const oldScriptView = isScriptBuffer(b) ? [b.title, b.lv.filter] : null;
      const oldChannelView = isChannelList(b) ? [b.title, b.lv.filter, b.lv.server] : null;
      updateBufferFields(b, body);
      if (oldScriptView && (b.title !== oldScriptView[0] || b.lv.filter !== oldScriptView[1])) b.scriptSelY = null;
      if (oldChannelView && (b.title !== oldChannelView[0] || b.lv.filter !== oldChannelView[1] || b.lv.server !== oldChannelView[2])) b.channelSelY = null;
      renderSidebar();
      updateTitle();
      if (b.id === S.active) { renderHeader(); renderComposer(); }
      break;
    }
    case 'buffer_cleared': {
      const b = S.buffers.get(bid);
      if (!b) return;
      updateBufferFields(b, body || {});
      b.lines = []; b.hasMore = false; b.fetched = 0; b.scriptSelY = null;
      b.channelSelY = null;
      b.lastReadId = null; b.firstLineUnread = false; clearSavedAnchor(b);
      if (b.id === S.active) renderMessages();
      break;
    }
    case 'buffer_lines_filtered': {
      const b = S.buffers.get(bid);
      if (!b || b.type === 'free') break;
      updateBufferFields(b, body || {});
      b.filterRefreshNeeded = true;
      // Inactive buffers refresh on activation; coalesce events during a fetch.
      if (b.id === S.active && !b.lazy) {
        refreshBufferFilterHistory(b).catch(() => {});
        readBufferFilterState(b);
      }
      break;
    }
    case 'buffer_line_added': onLineAdded(bid, body); break;
    case 'buffer_line_removed': {
      const b = S.buffers.get(bid);
      // WeeChat removes trailing free-content rows by id. Clearing an interior
      // row instead arrives as buffer_line_data_changed with an empty message.
      if (!b || b.type !== 'free' || body?.id == null) return;
      const i = b.lines.findIndex(l => l.id != null && String(l.id) === String(body.id));
      if (i < 0) return;
      const [removed] = b.lines.splice(i, 1);
      b.fetched = b.lines.length;
      b.hasMore = false;
      if (b.linesCount != null) b.linesCount = Math.max(0, b.linesCount - 1);
      if (b.linesFiltered != null && removed.displayed === false) b.linesFiltered = Math.max(0, b.linesFiltered - 1);
      if (b.scriptSelY === removed.y) b.scriptSelY = null;
      if (b.channelSelY === removed.y) b.channelSelY = null;
      if (b.id === S.active) {
        if (b.lv.plugin === 'fset' && S.fsetSelY === removed.y) S.fsetSelY = null;
        if (S.search) { refreshSearchHits(b); updateSearchUI(); }
        scheduleRerender();
      }
      break;
    }
    case 'buffer_line_data_changed': {
      const b = S.buffers.get(bid);
      if (!b || !body) return;
      const i = b.type === 'free' ? b.lines.findIndex(l => l.y === body.y) : b.lines.findIndex(l => l.id === body.id);
      if (i >= 0) {
        if (b.linesFiltered != null) b.linesFiltered += Number(body.displayed === false) - Number(b.lines[i].displayed === false);
        b.lines[i] = body;
      }
      if (b.id === S.active) {
        if (S.search) { refreshSearchHits(b); updateSearchUI(); }
        scheduleRerender();
      }
      break;
    }
    case 'typing_nick_changed': case 'typing_set_nick': {
      const b = S.buffers.get(bid);
      if (!b || !body || !body.nick || body.nick === b.lv.nick) return;
      if (!b.typers) b.typers = new Map();
      clearTimeout(b.typers.get(body.nick));
      if (body.state === 'active' || body.state === 'paused') {
        // WeeChat clears stale states itself; this is only a safety net.
        b.typers.set(body.nick, setTimeout(() => { b.typers.delete(body.nick); renderTyping(); }, 30000));
      } else b.typers.delete(body.nick);
      if (b.id === S.active) renderTyping();
      break;
    }
    case 'typing_buffer_reset': case 'typing_reset_buffer': {
      const b = S.buffers.get(bid);
      if (!b || !b.typers) return;
      for (const t of b.typers.values()) clearTimeout(t);
      b.typers.clear();
      if (b.id === S.active) renderTyping();
      break;
    }
    case 'nicklist_nick_added': case 'nicklist_nick_changed': {
      const b = S.buffers.get(bid);
      if (!b || !body || !b.nicksLoaded) return;   // members not loaded yet: fetched fresh on open
      b.nicks.set(String(body.id), body);
      nicklistChanged(b);
      break;
    }
    case 'nicklist_nick_removing': {
      const b = S.buffers.get(bid);
      if (!b || !body || !b.nicksLoaded) return;   // members not loaded yet: fetched fresh on open
      b.nicks.delete(String(body.id));
      nicklistChanged(b);
      break;
    }
    case 'nicklist_group_removing': {
      const b = S.buffers.get(bid);
      if (!b || !body || !b.nicksLoaded) return;   // members not loaded yet: fetched fresh on open
      const gid = String(body.id);
      for (const [k, n] of b.nicks) if (String(n.parent_group_id) === gid) b.nicks.delete(k);
      nicklistChanged(b);
      break;
    }
    case 'upgrade': toast('WeeChat is upgrading…'); break;
    case 'upgrade_ended':
      toast('WeeChat upgrade complete');
      request('GET', `/api/buffers?lines=-${PREVIEW_LINES}&nicks=false&colors=ansi`).then(r => onBuffersLoaded(r.body || [])).catch(() => {});
      break;
    case 'quit': S.quitting = true; toast('WeeChat is quitting', { error: true }); break;
  }
}

function onLineAdded(bid, line) {
  const b = S.buffers.get(bid);
  if (!b || !line) return;
  receiveWhois(b, line);
  if ((line.tags || []).some(tag => ['irc_mode', 'irc_221', 'irc_381', 'irc_385'].includes(tag))) readOperatorStatus(b);
  if (b.type === 'free') {
    const i = b.lines.findIndex(l => l.y === line.y);
    if (i >= 0) {
      if (b.linesFiltered != null) b.linesFiltered += Number(line.displayed === false) - Number(b.lines[i].displayed === false);
      b.lines[i] = line;
    } else {
      b.lines.push(line);
      if (b.linesCount != null) b.linesCount++;
      if (b.linesFiltered != null && line.displayed === false) b.linesFiltered++;
    }
    b.fetched = b.lines.length;
    if (b.id === S.active) scheduleRerender();
    return;
  }
  if (b.linesCount != null) b.linesCount++;
  if (b.linesFiltered != null && line.displayed === false) b.linesFiltered++;
  b.lines.push(line);
  if (b.lines.length > MAX_LINES) {
    b.lines.splice(0, b.lines.length - MAX_LINES);
    b.hasMore = true;
    if (b.savedAnchor && !validSavedAnchor(b)) clearSavedAnchor(b);
  }
  const isActive = b.id === S.active;
  const following = isActive && (S.pinned || b.type === 'free') && !b.savedAnchor;
  const seen = following && !document.hidden;
  const visible = line.displayed !== false;
  const tags = line.tags || [];
  const self = tags.includes('self_msg');
  const lvl = notifyLevel(b);
  const priority = line.highlight && line.notify_level >= 0 ? 3 : line.notify_level;
  const mention = visible && !self && lvl != null && lvl !== 'none' && priority >= 2;
  if ((!isActive || b.lazy) && b.savedAnchor && isVisibleLine(b, line)) b.savedNewCount = (b.savedNewCount || 0) + 1;
  if (!seen && visible && !self && Number.isInteger(priority) && priority >= 0 && priority <= 3) {
    b.activityCounts[priority]++;
    updateActivityCounts(b);
    renderSidebarSoon();
    updateTitle();
  }
  if (isActive) {
    appendLine(line);
    if (seen) markReadSoon(b);
  }
  if (mention && (!seen)) notify(b, line);
}

/* ─── Auto-switch after /join and /query ─────────────────────────────── */
function noteSwitchIntent(buf, text) {
  const m = text.match(/^\/(j|join|q|query)\s+(?:-\S+\s+)*(\S+)/i);
  if (!m) return;
  let target = m[2].split(',')[0];
  const isJoin = m[1].toLowerCase().startsWith('j');
  if (isJoin && !/^[#&!+]/.test(target)) target = '#' + target;
  const server = buf.lv.server || null;
  const existing = [...S.buffers.values()].find(b => b.short_name?.toLowerCase() === target.toLowerCase() && (!server || b.lv.server === server));
  if (existing) { activate(existing.id); return; }
  S.pendingSwitch = { name: target.toLowerCase(), server, until: Date.now() + 15000 };
}
function maybeAutoSwitch(b) {
  if (maybeOpenChannelList(b)) return;
  const r = S.restore;
  if (r && b.name === r.name) {
    S.restore = null;
    if (Date.now() < r.until && S.active === r.from) activate(b.id);
    return;
  }
  const p = S.pendingSwitch;
  if (!p || Date.now() > p.until) return;
  if ((b.short_name || '').toLowerCase() === p.name && (!p.server || b.lv.server === p.server)) {
    S.pendingSwitch = null;
    activate(b.id);
  }
}

/* ─── Read-state sync with WeeChat ─────────────────────────────────────── */
// Throttled, not debounced: at most one sync every ~5 s while messages keep
// arriving, and still one shortly after a quiet channel gets a message.
let readTimer = null, lastReadSync = 0;
function markReadSoon(b) {
  if (!settings.syncRead || readTimer) return;
  const wait = Math.max(1500, 5000 - (Date.now() - lastReadSync));
  readTimer = setTimeout(() => {
    readTimer = null;
    if (S.active === b.id && !document.hidden && S.connected) { lastReadSync = Date.now(); sendInput(b, '/buffer set hotlist -1'); }
  }, wait);
}
