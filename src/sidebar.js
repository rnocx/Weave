/* ═══════════════════════════════════════════════════════════════════════════
   Buffer switching
   ═══════════════════════════════════════════════════════════════════════════ */
function activate(id, { force = false, follow = false } = {}) {
  const b = S.buffers.get(id);
  if (!b) return;
  const prev = S.buffers.get(S.active);
  if (prev && prev.id === id && !force) { closeDrawers(); return; }
  if (prev && prev.id !== id) {
    saveDraft(prev, $('#input').value);
    stopTyping();
    if (!(prev.lazy && prev.savedAnchor)) {
      const anchor = !S.pinned && prev.type !== 'free' ? captureScrollAnchor() : null;
      if (anchor) {
        prev.savedAnchor = anchor;
        prev.savedNewCount = S.newCount;
      } else {
        clearSavedAnchor(prev);
        advanceReadMarker(prev);
        if (settings.syncRead && S.connected) sendInput(prev, '/buffer set unread');
      }
    }
  }
  closeSearch({ render: false });   // search belongs to the buffer being left
  S.active = id;
  const saved = !follow ? validSavedAnchor(b) : null;
  const keepPendingSaved = !saved && !follow && !!b.savedAnchor && b.lazy;
  if (!saved && !keepPendingSaved) clearSavedAnchor(b);
  if (!saved) b.renderCount = RENDER_WINDOW;
  store.set('lastBuffer', b.name);
  if (!saved && !keepPendingSaved) markRead(b);
  closeNotifications(b);
  S.comp = null;
  cancelPasteConfirm();
  setHint('');
  $('#input').value = b.draft || '';
  autosize();
  renderHeader();
  b.openAtEnd = follow || !settings.openAtMarker;   // ensureLoaded() renders again with this
  if (saved) {
    renderMessages({ follow: false, anchor: saved });
    restoreScrollAnchor(saved);
    S.newCount = b.savedNewCount || 0;
    updateJump();
  } else {
    renderMessages({ follow: b.openAtEnd });
  }
  renderNicklist();
  renderComposer();
  renderSidebar();
  updateTitle();
  closeDrawers();
  closePopover();
  if (b.lazy && S.connected) ensureLoaded(b);
  if (S.connected) {
    readOperatorStatus(b);
    if (b.filterRefreshNeeded && !b.lazy) refreshBufferFilterHistory(b).catch(() => {});
    readBufferFilterState(b);
    if (settings.syncRead && !saved && !keepPendingSaved) sendInput(b, '/buffer set hotlist -1');
    if (settings.syncCurrent && !saved && !keepPendingSaved) sendInput(b, '/buffer ' + b.name);
  }
  if (!matchMedia('(hover: none)').matches) $('#input').focus({ preventScroll: true });
}

function sidebarOrder() { return buildGroups().flatMap(g => [g.server, ...(isCollapsed(g.key) ? [] : g.items)].filter(Boolean)); }

function cycleBuffer(dir) {
  const order = buildGroups().flatMap(g => [g.server, ...g.items].filter(Boolean));
  if (!order.length) return;
  const i = order.findIndex(b => b.id === S.active);
  activate(order[(i + dir + order.length) % order.length].id);
}
function otherUnreadBuffers() {
  return [...S.buffers.values()].filter(b => !b.hidden && b.id !== S.active && (b.unread || b.mentions));
}
function nextActive() {
  const target = otherUnreadBuffers().sort((a, b) => Number(!a.mentions) - Number(!b.mentions) || a.number - b.number)[0];
  if (target) activate(target.id);
}

/* ═══════════════════════════════════════════════════════════════════════════
   Rendering — sidebar
   ═══════════════════════════════════════════════════════════════════════════ */
const collapsed = new Set(store.get('collapsed', []));
const isCollapsed = key => collapsed.has(key);

// Sidebar layout (#24), kept in this browser only — WeeChat's own buffer
// numbers are untouched. Buffers are referenced by their full name.
const layout = Object.assign({ pinned: [], networks: [], order: {} }, store.get('layout', {}));
const saveLayout = () => store.set('layout', layout);
// Old browser preferences must never overwrite WeeChat's configuration.
if (layout.notify || layout.muted) { delete layout.notify; delete layout.muted; saveLayout(); }
const notifyLevel = b => b.notify ?? null;
const NOTIFY_LEVELS = { all: 'All activity', message: 'Messages', highlight: 'Highlights and private messages', none: 'Mute' };
const NOTIFY_ICONS = { highlight: 'at', none: 'bellOff' };
const isServerBuf = b => b.lv.plugin === 'irc' && b.lv.type === 'server';
const naturalGroupKey = b => (b.lv.plugin === 'irc' && b.lv.server ? 'irc:' + b.lv.server : 'core');

function buildGroups() {
  const bufs = [...S.buffers.values()].filter(b => !b.hidden).sort((a, b) => (a.number - b.number) || (a.id < b.id ? -1 : 1));
  const pinned = new Set(layout.pinned);
  const groups = new Map();
  for (const b of bufs) {
    if (pinned.has(b.name) && !isServerBuf(b)) continue;   // shown in the Pinned group instead
    const lv = b.lv;
    const key = naturalGroupKey(b);
    const label = key === 'core' ? 'WeeChat' : lv.server;
    if (!groups.has(key)) groups.set(key, { key, label, server: null, items: [], min: b.number });
    const g = groups.get(key);
    if (isServerBuf(b)) g.server = b; else g.items.push(b);
  }
  const networkPos = new Map(layout.networks.map((key, i) => [key, i]));
  const rank = g => networkPos.has(g.key) ? networkPos.get(g.key) : 1e6 + g.min;
  const list = [...groups.values()].sort((a, b) => (a.key === 'core' ? -1 : b.key === 'core' ? 1 : rank(a) - rank(b)));
  for (const g of list) applyCustomOrder(g);
  const byName = new Map(bufs.map(b => [b.name, b]));
  const pinnedItems = layout.pinned.map(n => byName.get(n)).filter(b => b && !isServerBuf(b));
  if (pinnedItems.length) list.unshift({ key: 'pinned', label: 'Pinned', server: null, items: pinnedItems, min: -1 });
  return list;
}

// Buffers the user has ordered come first in that order; others keep WeeChat's order after them.
function applyCustomOrder(g) {
  const order = layout.order[g.key];
  if (!order?.length) return;
  const pos = new Map(order.map((n, i) => [n, i]));
  const base = new Map(g.items.map((b, i) => [b, i]));
  const rank = b => pos.has(b.name) ? pos.get(b.name) : 1e6 + base.get(b);
  g.items.sort((a, b) => rank(a) - rank(b));
}

function groupOf(b) { return buildGroups().find(g => g.items.includes(b)); }
function setGroupOrder(key, items) {
  if (key === 'pinned') layout.pinned = items.map(b => b.name);
  else layout.order[key] = items.map(b => b.name);
  saveLayout();
  renderSidebar();
}
function togglePin(b) {
  const i = layout.pinned.indexOf(b.name);
  if (i >= 0) layout.pinned.splice(i, 1); else layout.pinned.push(b.name);
  saveLayout();
  renderSidebar();
}
async function setNotifyLevel(b, lvl) {
  if (!S.connected || b.notifyBusy || !Object.hasOwn(NOTIFY_LEVELS, lvl) || lvl === notifyLevel(b)) return;
  const ws = S.ws;
  b.notifyBusy = true;
  try {
    await request('POST', '/api/input', { buffer_name: b.name, command: '/buffer notify ' + lvl });
    if (ws !== S.ws || !S.connected || S.buffers.get(b.id) !== b) return;
    // Verify the server value: successful input delivery need not mean that
    // WeeChat accepted the command. Older relays omit notify from buffer JSON.
    const r = await request('GET', `/api/buffers/${b.id}?lines=0&nicks=false`);
    if (ws !== S.ws || !S.connected || S.buffers.get(b.id) !== b) return;
    updateBufferFields(b, r.body || {});
    if (!Object.hasOwn(NOTIFY_LEVELS, r.body?.notify)) await refreshNotifyLevels(true);
    if (ws !== S.ws || !S.connected || S.buffers.get(b.id) !== b) return;
    if (notifyLevel(b) !== lvl) throw new Error('WeeChat did not confirm the notification setting');
    toast(`${bufLabel(b)}: ${NOTIFY_LEVELS[lvl].toLowerCase()}`);
  } catch (e) {
    if (ws === S.ws) toast(e.message || 'Could not change WeeChat notifications', { error: true });
  } finally {
    b.notifyBusy = false;
    renderSidebar(); updateTitle();
  }
}
function moveBuffer(b, dir) {
  if (b && isServerBuf(b)) { moveNetwork(naturalGroupKey(b), dir); return; }
  const g = b && groupOf(b);
  if (!g) return;
  const items = [...g.items], i = items.indexOf(b), j = i + dir;
  if (j < 0 || j >= items.length) return;
  [items[i], items[j]] = [items[j], items[i]];
  setGroupOrder(g.key, items);
}
function resetOrder(key) { delete layout.order[key]; saveLayout(); renderSidebar(); }

function setNetworkOrder(keys) {
  const visible = new Set(keys);
  let index = 0;
  // Keep places for networks temporarily absent from the relay's buffer list.
  layout.networks = layout.networks.map(key => visible.has(key) ? keys[index++] : key).concat(keys.slice(index));
  saveLayout();
  renderSidebar();
}
function moveNetwork(key, dir) {
  const keys = buildGroups().filter(g => g.key.startsWith('irc:')).map(g => g.key);
  const from = keys.indexOf(key), to = from + dir;
  if (from < 0 || to < 0 || to >= keys.length) return;
  [keys[from], keys[to]] = [keys[to], keys[from]];
  setNetworkOrder(keys);
}

/* ─── Mark as read (#22) ───────────────────────────────────────────────── */
function markRead(b) {
  b.activityCounts = [0, 0, 0, 0];
  b.unread = 0; b.mentions = 0;
  if (b.id !== S.active) {
    clearSavedAnchor(b);
    advanceReadMarker(b);
  }
}
function markBufferRead(b) {
  markRead(b);
  clearSavedAnchor(b);
  advanceReadMarker(b);
  renderSidebar(); updateTitle();
  if (settings.syncRead && S.connected) { sendInput(b, '/buffer set hotlist -1'); sendInput(b, '/buffer set unread'); }
}
function markAllRead() {
  let n = 0;
  for (const b of S.buffers.values()) {
    if (b.unread || b.mentions) n++;
    markRead(b);
    clearSavedAnchor(b);
    advanceReadMarker(b);
  }
  renderSidebar(); updateTitle();
  // Two commands cover every buffer: clear WeeChat's hotlist and move all read markers.
  if (settings.syncRead && S.connected) {
    const core = { name: 'core.weechat' };
    sendInput(core, '/hotlist clear');
    sendInput(core, '/allbuf /buffer set unread');
  }
  if (n) toast(`Marked ${n} buffer${n === 1 ? '' : 's'} as read`);
}

function bufIcon(b) {
  const lv = b.lv;
  if (lv.type === 'private') return settings.privateAvatars ? avatar(b.short_name || b.name) : ico('user');
  if (lv.type === 'channel') return ico('hash');
  if (lv.type === 'server') return ico('server');
  if (b.name === 'core.weechat') return ico('term');
  return ico('grid');
}
function bufLabel(b) {
  const n = b.short_name || b.name || '?';
  return b.lv.type === 'channel' && n.startsWith('#') ? n.slice(1) : n;
}
function badgeHtml(b) {
  if (b.mentions) return `<span class="badge">${b.mentions}</span>`;
  if (b.unread) return `<span class="badge soft">${b.unread > 999 ? '999+' : b.unread}</span>`;
  return '';
}

function renderSidebar() {
  const list = $('#bufList');
  if (!list) return;
  // Replacing a pressed button cancels its click in WKWebView. Keep the
  // target connected until the pointer gesture (including click) finishes.
  if (S.drag || S.sidebarPress) { S.sidebarPending = true; return; }
  S.sidebarPending = false;
  const scroll = list.scrollTop;
  let html = '';
  const visible = b => !settings.unreadOnly || b.id === S.active || b.unread || b.mentions;
  const groups = buildGroups().map(g => ({ ...g, items: g.items.filter(visible) }))
    .filter(g => g.items.length || (g.server && visible(g.server)));
  const totalUnread = [...S.buffers.values()].reduce((total, b) => total + b.unread, 0);
  if (totalUnread > 5000) {
    html += `<button class="mark-all" type="button" data-markall title="Mark all as read (Shift+Esc)">${ico('checks', 'i-sm')}<span>Mark all as read</span></button>`;
  }
  const draggable = !TOUCH_MQ.matches;
  for (const g of groups) {
    const col = !settings.unreadOnly && g.key !== 'core' && isCollapsed(g.key);
    if (g.key !== 'core') {   // the core WeeChat buffer sits at the top without a header
      const s = g.server;
      const hidden = col ? g.items.reduce((a, b) => ({ m: a.m + b.mentions, u: a.u + b.unread }), { m: 0, u: 0 }) : { m: 0, u: 0 };
      const gm = (s?.mentions || 0) + hidden.m, gu = (s?.unread || 0) + hidden.u;
      const cls = ['grp-name', s && s.id === S.active ? 'active' : '', gu ? 'unread' : ''].join(' ');
      html += `<div class="grp${col ? ' collapsed' : ''}${g.key === 'pinned' ? ' grp-pinned' : ''}" data-group="${esc(g.key)}">` +
        `<button class="grp-toggle" type="button" data-toggle="${esc(g.key)}" title="${col ? 'Expand' : 'Collapse'}">${ico('chev')}</button>` +
        `<button class="${cls}" type="button" ${g.key.startsWith('irc:') ? `data-network="${esc(g.key)}"${draggable ? ' draggable="true"' : ''} title="${draggable ? 'Drag to reorder network; right-click for options' : 'Long-press for network options'}"` : ''} ${s ? `data-id="${esc(s.id)}"` : `data-toggle="${esc(g.key)}"`}>${g.key === 'pinned' ? ico('pin', 'i-sm') : ''}<span>${esc(g.label)}</span></button>` +
        (gm ? `<span class="badge">${gm}</span>` : gu && col ? `<span class="badge soft">${gu}</span>` : '') +
        `</div>`;
    }
    if (col) continue;
    for (const b of g.items) {
      const lvl = notifyLevel(b);
      const notifyIcon = NOTIFY_ICONS[lvl];
      const cls = ['buf', b.id === S.active ? 'active' : '', b.unread || b.mentions ? 'unread' : '', lvl != null && lvl !== 'all' ? 'muted' : ''].join(' ');
      const closable = b.lv.type === 'channel' || b.lv.type === 'private' || (b.lv.plugin && b.lv.plugin !== 'core' && b.lv.plugin !== 'irc');
      const confirming = S.closeConfirm?.id === b.id;
      const leaveLabel = b.lv.type === 'channel' ? 'Leave channel' : 'Close';
      const srv = g.key === 'pinned' && b.lv.server ? `<span class="b-srv">${esc(b.lv.server)}</span>` : '';
      html += `<div class="buf-row${confirming ? ' confirming' : ''}" data-group="${esc(g.key)}"><button class="${cls}" type="button" data-id="${esc(b.id)}" title="${esc(b.name)}"${draggable ? ' draggable="true"' : ''}>` +
        `<span class="b-ico">${bufIcon(b)}</span><span class="b-name">${esc(bufLabel(b))}</span>${srv}${otrBadgeHtml(b)}` +
        (notifyIcon ? `<span class="b-muted" title="${NOTIFY_LEVELS[lvl]}">${ico(notifyIcon)}</span>` : '') +
        `${badgeHtml(b)}</button>` +
        (closable ? `<button class="b-close" type="button" data-close="${esc(b.id)}" title="${confirming ? 'Tap again to confirm' : leaveLabel}" aria-label="${leaveLabel} ${esc(bufLabel(b))}">` +
          (confirming ? `<span>${b.lv.type === 'channel' ? 'Leave?' : 'Close?'}</span>` : ico('x')) + `</button>` : '') +
        `</div>`;
    }
  }
  list.innerHTML = html;
  list.scrollTop = scroll;
  // With the sidebar hidden on phones, show other buffers' activity on the menu button.
  const activity = otherUnreadBuffers();
  const mention = activity.some(b => b.mentions);
  const unread = activity.length > 0;
  const mb = $('#btnMenu');
  mb.classList.toggle('has-mention', mention);
  mb.classList.toggle('has-unread', !mention && unread);
  mb.title = mention ? 'Buffers — new mentions' : unread ? 'Buffers — unread messages' : 'Buffers';
  const next = $('#btnNextActivity');
  if (next) {
    next.hidden = !settings.nextActivityButton;
    next.disabled = !unread;
    const count = activity.length;
    $('.next-activity-count', next).textContent = count > 99 ? '99+' : count;
    next.setAttribute('aria-label', `Next activity, ${count} unread buffer${count === 1 ? '' : 's'}`);
  }
}
let sidebarRaf = 0;
function renderSidebarSoon() { if (!sidebarRaf) sidebarRaf = requestAnimationFrame(() => { sidebarRaf = 0; renderSidebar(); }); }

/* ─── Header, composer ────────────────────────────────────────────────── */
function activeBuf() { return S.buffers.get(S.active); }

function renderHeader() {
  renderOperatorControl();
  renderOtrControl();
  const b = activeBuf();
  const t = $('#tbTitle'), topic = $('#tbTopic');
  const compact = settings.density === 'compact' && settings.compactTitlebar && b?.lv.type === 'channel';
  t.closest('.topbar').classList.toggle('compact-channel', compact);
  topic.title = compact ? '' : 'Click to expand';
  if (!b) { t.innerHTML = ''; topic.innerHTML = ''; return; }
  const lv = b.lv;
  let pre = '';
  if (lv.type === 'channel') pre = `<span class="hash">#</span>`;
  else if (lv.type === 'private') pre = avatar(b.short_name || b.name);
  const label = bufLabel(b);
  const tooltip = text => compact ? ` title="${esc(text)}"` : '';
  t.innerHTML = pre + `<span class="t"${tooltip('#' + label)}>${esc(label)}</span>` +
    (b.modes ? `<span class="chip${compact ? ' tb-modes' : ''}"${tooltip(b.modes)}>${esc(b.modes)}</span>` : '') +
    (lv.server && lv.type !== 'server' ? `<span class="chip"${tooltip(lv.server)}>${esc(lv.server)}</span>` : '');
  topic.innerHTML = b.title ? renderAnsi(b.title, { media: !compact }) : '';
  if (compact) topic.title = topic.textContent;
  topic.classList.remove('open');
  const irc = lv.plugin === 'irc' && (lv.type === 'channel' || lv.type === 'private');
  const f = $('#btnFilter');
  f.hidden = !irc;
  renderSmartFilterControls();
  $('#btnSearch').hidden = b.type === 'free';
  $('#fsetBar').hidden = b.lv.plugin !== 'fset';
  renderScriptBar();
  renderChannelListBar();
  const hasNl = !!b.nicklist;
  $('#btnMembers').hidden = !hasNl;
  document.title = titleText();
}

function renderComposer() {
  const b = activeBuf();
  const nick = b?.lv.nick || '';
  $('#myNick').textContent = nick;
  renderTyping();
  const host = uploadsEnabled() ? uploadHost() : '';
  $('#btnAttach').hidden = !host;
  $('#btnAttach').title = host ? `Upload files to ${host} (or drop / paste them)` : '';
  const lv = b?.lv || {};
  $('#input').placeholder = !b ? 'Message' :
    lv.type === 'channel' ? `Message #${bufLabel(b)}` :
    lv.type === 'private' ? `Message ${b.short_name}${['encrypted', 'verified'].includes(otrLevel(b)) ? ' (encrypted)' : ''}` :
    lv.plugin === 'fset' ? 'Filter options (e.g. relay.* or c:weechat.color.*), or type a command' :
    isScriptBuffer(b) ? 'Filter scripts (words, tags, language), or type a command' :
    isChannelList(b) ? 'Filter channels (n:name, t:topic, u:100), or type a command' :
    `Type a command for ${b.short_name || b.name}`;
  updateSendBtn();
}

function renderEmpty() {
  $('#scriptBar').hidden = true;
  $('#channelListBar').hidden = true;
  $('#msgs').innerHTML = `<div class="buf-empty"><div class="big">${ico('msg')}</div><h3>No buffer selected</h3><div>Pick a buffer from the sidebar.</div></div>`;
  $('#tbTitle').innerHTML = ''; $('#tbTopic').innerHTML = '';
  $('.topbar').classList.remove('compact-channel');
}
