/* ═══════════════════════════════════════════════════════════════════════════
   Rendering — nicklist
   ═══════════════════════════════════════════════════════════════════════════ */
const NICK_RANKS = [['~', 'Owners'], ['&', 'Admins'], ['@', 'Operators'], ['%', 'Half-ops'], ['+', 'Voiced']];
function nickRank(n) { const p = (n.prefix || '').trim(); const i = NICK_RANKS.findIndex(r => p.includes(r[0])); return i < 0 ? NICK_RANKS.length : i; }

const NICK_STYLE_OPTIONS = ['weechat.look.color_nick_offline', 'weechat.color.chat_nick_offline', 'weechat.color.nicklist_away'];
const NICK_STYLE = { enabled: null, ansi: '', awayAnsi: null, pending: null, epoch: 0, dirty: false };
function resetNickStyle() {
  NICK_STYLE.epoch++; NICK_STYLE.enabled = null; NICK_STYLE.ansi = ''; NICK_STYLE.awayAnsi = null; NICK_STYLE.pending = null; NICK_STYLE.dirty = false;
}
function isAwayNick(nick) { return /^(?:weechat\.color\.)?nicklist_away$/.test(nick?.color_name || ''); }
function offlineNickColor(b, nick) {
  if (!nick || NICK_STYLE.enabled !== true || b?.lv.plugin !== 'irc' || b.lv.type !== 'channel' || !b.nicklist || !b.nicksLoaded) return null;
  if (!b.nickNames) b.nickNames = new Set([...b.nicks.values()].map(n => ircFold(n.name)));
  return b.nickNames.has(ircFold(nick)) ? null : (ansiFg(NICK_STYLE.ansi) || 'var(--text)');
}
function nicklistChanged(b) {
  b.nickNames = null;
  if (b.id !== S.active) return;
  scheduleNicklist();
  if (NICK_STYLE.enabled === true) scheduleRerender();
}

// Resolve colors in WeeChat itself, including palette aliases. This snapshot
// works on stable relays too, without printing config queries into chat.
function readNickStyle() {
  if (!S.connected) return Promise.resolve();
  if (NICK_STYLE.pending) return NICK_STYLE.pending;
  const ws = S.ws;
  const pending = (async () => {
    do {
      NICK_STYLE.dirty = false;
      const epoch = NICK_STYLE.epoch;
      const b = [...S.buffers.values()].find(buffer => buffer.lv.plugin === 'core') || activeBuf();
      if (!b) return;
      const token = 'nick' + Date.now().toString(36) + Math.random().toString(36).slice(2);
      const color = '${base_encode:64,${modifier:color_encode_ansi,,${color:chat_nick_offline}}}';
      const awayColor = '${base_encode:64,${modifier:color_encode_ansi,,${color:nicklist_away}}}';
      try {
        await request('POST', '/api/input', { buffer_name: b.name,
          command: '/eval /buffer set localvar_set_weave_nick_style ' + token + ':${if:${weechat.look.color_nick_offline}?1:0}:' + color + ':' + awayColor });
        await new Promise(resolve => setTimeout(resolve, 50));
        if (ws !== S.ws || !S.connected) return;
        const response = await request('GET', `/api/buffers/${b.id}?lines=0&nicks=false`);
        if (ws !== S.ws || !S.connected) return;
        if (epoch !== NICK_STYLE.epoch) continue;
        const raw = response.body?.local_variables?.weave_nick_style;
        const match = typeof raw === 'string' && raw.match(new RegExp('^' + token + ':([01]):([A-Za-z0-9+/]*={0,2}):([A-Za-z0-9+/]*={0,2})$'));
        if (!match) return;
        const ansi = atob(match[2]), awayAnsi = atob(match[3]);
        if (![ansi, awayAnsi].every(value => /^(?:\x1b\[[0-9;]*m)*$/.test(value))) return;
        const enabled = match[1] === '1';
        const changed = enabled !== NICK_STYLE.enabled || ansi !== NICK_STYLE.ansi || awayAnsi !== NICK_STYLE.awayAnsi;
        NICK_STYLE.enabled = enabled; NICK_STYLE.ansi = ansi; NICK_STYLE.awayAnsi = awayAnsi;
        if (changed) { scheduleRerender(); scheduleNicklist(); }
      } catch { return; }
    } while (NICK_STYLE.dirty && ws === S.ws && S.connected);
  })().finally(() => { if (NICK_STYLE.pending === pending) NICK_STYLE.pending = null; });
  NICK_STYLE.pending = pending;
  return pending;
}

function renderNicklist() {
  const b = activeBuf();
  const nl = $('#nicklist');
  const wide = matchMedia('(min-width: 1081px)').matches;
  const has = !!b?.nicklist;
  if (wide) nl.hidden = !(has && settings.nicklist);
  else nl.hidden = !has;
  $('#btnMembers').classList.toggle('on', wide ? (has && settings.nicklist) : nl.classList.contains('open'));
  if (!has) { $('#memberCount').textContent = ''; return; }
  if (!b.nicksLoaded) {
    $('#memberCount').textContent = '…'; $('#nlCount').textContent = '';
    $('#nlBody').innerHTML = '<div class="nl-sec">Loading members…</div>';
    return;
  }
  let count = 0;
  for (const n of b.nicks.values()) if (n.visible !== false) count++;
  $('#memberCount').textContent = count;
  $('#nlCount').textContent = count;
  // Building the list is the costly part: skip it while it can't be seen
  // (closed drawer on phones, hidden panel) and catch up when it opens.
  const shown = wide ? settings.nicklist : nl.classList.contains('open');
  if (!shown) { S.nlDirty = true; return; }
  S.nlDirty = false;
  const nicks = [];
  const perRank = new Array(NICK_RANKS.length + 1).fill(0);
  for (const n of b.nicks.values()) {
    if (n.visible === false) continue;
    n._rank = nickRank(n);
    perRank[n._rank]++;
    nicks.push(n);
  }
  nicks.sort((x, y) => x._rank - y._rank || x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }));
  let html = '', rank = -1;
  for (const n of nicks) {
    const r = n._rank;
    if (r !== rank) {
      rank = r;
      html += `<div class="nl-sec">${r < NICK_RANKS.length ? NICK_RANKS[r][1] : 'Members'} — ${perRank[r]}</div>`;
    }
    const away = isAwayNick(n);
    const col = away ? (ansiFg(NICK_STYLE.awayAnsi ?? n.color) || 'var(--text)') : nickCss(n.name, n.color);
    html += `<button class="nk${away ? ' away' : ''}" type="button" data-nick="${esc(n.name)}"${away ? ` title="Away" aria-label="${esc(n.name)} (away)"` : ''}>` +
      `<span class="nk-pf" style="${n.prefix_color ? 'color:' + (ansiFg(n.prefix_color) || 'inherit') : ''}">${esc((n.prefix || '').trim())}</span>` +
      `<span class="nk-name"${col ? ` style="color:${col}"` : ''}>${away ? renderAnsi(n.name, { links: false, foreground: col, foregroundStyle: ansiStyle(NICK_STYLE.awayAnsi ?? n.color) }) : esc(n.name)}</span>${away ? '<span class="nk-status" aria-hidden="true">(away)</span>' : ''}</button>`;
  }
  $('#nlBody').innerHTML = html;
  fitNicklistWidth();
}

let nicklistWidth = store.get('nickW', null);
if (!Number.isFinite(nicklistWidth)) nicklistWidth = null;
let nickMeasure;
function fitNicklistWidth() {
  const nl = $('#nicklist');
  if (nl.hidden || !nl.getClientRects().length) return;
  let width = nicklistWidth;
  if (width == null) {
    const sample = $('#nlBody .nk-name');
    const style = getComputedStyle(sample || $('#nlBody'));
    nickMeasure ||= document.createElement('canvas').getContext('2d');
    nickMeasure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    let longest = 0;
    for (const n of activeBuf()?.nicks.values() || []) {
      if (n.visible !== false) longest = Math.max(longest, nickMeasure.measureText(n.name + (isAwayNick(n) ? ' (away)' : '')).width);
    }
    // Body + row padding, rank column, gap, border and possible scrollbar.
    const body = $('#nlBody');
    const scrollbar = body.offsetWidth - body.clientWidth;
    width = Math.ceil(longest) + 52 + scrollbar;
  }
  const max = Math.max(96, Math.min(480, innerWidth * (innerWidth > 1080 ? 0.4 : 0.82)));
  width = Math.round(clamp(width, nicklistWidth == null ? 0 : 96, max));
  document.documentElement.style.setProperty('--nl-w', width + 'px');
  $('#nickResize').setAttribute('aria-valuenow', width);
  $('#nickResize').setAttribute('aria-valuemin', 0);
  $('#nickResize').setAttribute('aria-valuemax', Math.floor(max));
}

function initNickResize() {
  const handle = $('#nickResize'), app = $('#chatScreen');
  const current = () => $('#nicklist').getBoundingClientRect().width;
  const apply = width => { nicklistWidth = width; fitNicklistWidth(); };
  const save = () => { nicklistWidth = Math.round(current()); store.set('nickW', nicklistWidth); };
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX, startW = current();
    handle.classList.add('dragging'); app.classList.add('resizing');
    const move = ev => apply(startW + startX - ev.clientX);
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      handle.classList.remove('dragging'); app.classList.remove('resizing');
      save();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
  const reset = () => { nicklistWidth = null; store.del('nickW'); fitNicklistWidth(); };
  handle.addEventListener('dblclick', reset);
  handle.addEventListener('keydown', e => {
    const step = e.shiftKey ? 48 : 16;
    if (e.key === 'ArrowLeft') { apply(current() + step); save(); }
    else if (e.key === 'ArrowRight') { apply(current() - step); save(); }
    else if (e.key === 'Home') reset();
    else return;
    e.preventDefault();
  });
  window.addEventListener('resize', fitNicklistWidth);
}
// Join/part floods fire hundreds of events: rebuild at most every 150 ms,
// stretching towards 1 s for very large channels.
let nlTimer = 0;
function scheduleNicklist() {
  if (nlTimer) return;
  const delay = Math.min(1000, 150 + (activeBuf()?.nicks.size || 0) / 8);
  nlTimer = setTimeout(() => requestAnimationFrame(() => { nlTimer = 0; renderNicklist(); }), delay);
}

/* ═══════════════════════════════════════════════════════════════════════════
   Popovers (nick actions, join)
   ═══════════════════════════════════════════════════════════════════════════ */
let popEl = null;
function closePopover() { if (popEl) { popEl.remove(); popEl = null; overlaysClosed(); } }
function openPopover(anchor, html) {
  closePopover();
  const p = document.createElement('div');
  p.className = 'pop';
  p.innerHTML = html;
  document.body.appendChild(p);
  popEl = p;
  overlayOpened();
  if (isPhone()) { p.classList.add('sheet'); return p; }   // bottom sheet, positioned by CSS
  const r = anchor.getBoundingClientRect();
  // offsetWidth ignores the opening animation's scale(.97), which made wide
  // popovers overshoot the right edge.
  const pw = p.offsetWidth, ph = p.offsetHeight;
  let left = r.left, top = r.bottom + 6;
  if (left + pw > innerWidth - 8) left = innerWidth - pw - 8;
  if (top + ph > innerHeight - 8) top = Math.max(8, r.top - ph - 6);
  p.style.left = Math.max(8, left) + 'px';
  p.style.top = top + 'px';
  popEl = p;
  return p;
}

function ownPrefix(b) {
  const me = b.lv.nick;
  for (const n of b.nicks.values()) if (n.name === me) return (n.prefix || '').trim();
  return '';
}

function openNickMenu(anchor, nick) {
  const b = activeBuf();
  if (!b || !nick) return;
  const n = [...b.nicks.values()].find(x => x.name === nick);
  const col = nickCss(nick, n?.color);
  const isOp = [...ownPrefix(b)].some(prefix => ['~', '&', '@', '%'].includes(prefix));
  const isMe = nick === b.lv.nick;
  const role = n ? (NICK_RANKS[nickRank(n)]?.[1] || 'Member') : (b.lv.type === 'private' ? 'Private chat' : 'Not in channel');
  let html = `<div class="pop-h">${avatar(nick, col ? `color-mix(in srgb, ${col} 80%, #000)` : null)}<div style="min-width:0"><b${col ? ` style="color:${col}"` : ''}>${esc(nick)}</b><small>${esc(role.replace(/s$/, ''))}</small></div></div>`;
  html += `<button class="pop-i" data-act="mention">${ico('at')}Mention</button>`;
  if (!isMe && b.lv.plugin === 'irc') html += `<button class="pop-i" data-act="query">${ico('msg')}Private message</button>`;
  if (b.lv.plugin === 'irc') html += `<button class="pop-i" data-act="whois">${ico('info')}Whois</button>`;
  if (isOp && !isMe && b.lv.type === 'channel') {
    html += `<div class="pop-sep"></div><button class="pop-i danger" data-act="kick">${ico('kick')}Kick</button>`;
    html += `<button class="pop-i danger" data-act="kickban">${ico('ban')}Kick &amp; ban</button>`;
  }
  const p = openPopover(anchor, html);
  p.addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if ((act === 'kick' || act === 'kickban') && !btn.classList.contains('confirm')) {
      btn.classList.add('confirm');
      btn.lastChild.textContent = act === 'kick' ? `Click again to kick ${nick}` : `Click again to ban ${nick}`;
      return;
    }
    closePopover();
    if (act === 'mention') insertMention(nick);
    else if (act === 'query') { sendInput(b, '/query ' + nick); noteSwitchIntent(b, '/query ' + nick); }
    else if (act === 'whois') sendInput(b, '/whois ' + nick);
    else if (act === 'kick') sendInput(b, '/kick ' + nick);
    else if (act === 'kickban') sendInput(b, '/kickban ' + nick);
  });
}

function openNetworkMenu(anchor, key) {
  const networks = buildGroups().filter(g => g.key.startsWith('irc:'));
  const index = networks.findIndex(g => g.key === key), g = networks[index];
  if (!g) return;
  let html = `<div class="pop-h"><div><b>${esc(g.label)}</b><small>Network options</small></div></div>`;
  const network = g.server || g.items.find(b => b.lv.server);
  if (g.server) html += `<button class="pop-i" data-act="join" ${S.connected ? '' : 'disabled'}>${ico('plus')}Join a channel…</button>`;
  if (network) html += `<button class="pop-i" data-act="channels" ${S.connected ? '' : 'disabled'}>${ico('hash')}Browse channels</button>`;
  if (index > 0) html += `<button class="pop-i" data-act="up">${ico('chevUp')}Move network up</button>`;
  if (index < networks.length - 1) html += `<button class="pop-i" data-act="down">${ico('chevDown')}Move network down</button>`;
  if (layout.networks.length) html += `<button class="pop-i" data-act="reset-networks">${ico('refresh')}Reset network order</button>`;
  if (layout.order[key]) html += `<button class="pop-i" data-act="reset-channels">${ico('refresh')}Reset channel order</button>`;
  if (!html.includes('data-act=')) html += '<div class="pop-lbl">No other networks to move past</div>';
  const p = openPopover(anchor, html);
  p.addEventListener('click', e => {
    const action = e.target.closest('[data-act]')?.dataset.act;
    if (!action) return;
    closePopover();
    if (action === 'channels') { openChannelList(network); return; }
    if (action === 'join') { openJoinPopover(anchor, g.server); return; }
    if (action === 'up' || action === 'down') moveNetwork(key, action === 'up' ? -1 : 1);
    else if (action === 'reset-networks') { layout.networks = []; saveLayout(); renderSidebar(); }
    else if (action === 'reset-channels') resetOrder(key);
    $(`.grp-name[data-network="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  });
  $('button', p)?.focus({ preventScroll: true });
}

// Buffer menu (#24): right-click, or long-press on touch screens.
function openBufferMenu(anchor, b) {
  const g = groupOf(b);
  if (!g) return;
  const i = g.items.indexOf(b), pinned = layout.pinned.includes(b.name);
  const closable = b.lv.type === 'channel' || b.lv.type === 'private' || (b.lv.plugin && b.lv.plugin !== 'core' && b.lv.plugin !== 'irc');
  const where = b.lv.server ? `${b.lv.type === 'channel' ? 'Channel' : b.lv.type === 'private' ? 'Private chat' : 'Buffer'} on ${b.lv.server}` : b.name;
  let html = `<div class="pop-h"><span class="b-ico">${bufIcon(b)}</span><div style="min-width:0"><b>${esc(bufLabel(b))}</b><small>${esc(where)}</small></div></div>`;
  html += `<button class="pop-i" data-act="pin">${ico('pin')}${pinned ? 'Unpin' : 'Pin to top'}</button>`;
  if (i > 0) html += `<button class="pop-i" data-act="up">${ico('chevUp')}Move up</button>`;
  if (i < g.items.length - 1) html += `<button class="pop-i" data-act="down">${ico('chevDown')}Move down</button>`;
  if (b.unread || b.mentions) html += `<button class="pop-i" data-act="read">${ico('checks')}Mark as read</button>`;
  if (g.key !== 'pinned' && layout.order[g.key]) html += `<button class="pop-i" data-act="reset">${ico('refresh')}Reset order of ${esc(g.key === 'core' ? 'WeeChat' : g.label)}</button>`;
  html += `<div class="pop-sep"></div><div class="pop-lbl">WeeChat notifications</div>`;
  for (const [lvl, label] of Object.entries(NOTIFY_LEVELS)) {
    const on = notifyLevel(b) === lvl;
    html += `<button class="pop-i${on ? ' on' : ''}" data-act="notify" data-lvl="${lvl}" ${!S.connected || b.notifyBusy ? 'disabled' : ''} aria-pressed="${on}">${ico({ all: 'bell', message: 'bell', highlight: 'at', none: 'bellOff' }[lvl])}${label}${on ? ico('check', 'pop-check') : ''}</button>`;
  }
  if (closable) html += `<div class="pop-sep"></div><button class="pop-i danger" data-act="close">${ico('x')}${b.lv.type === 'channel' ? 'Leave channel' : 'Close'}</button>`;
  const p = openPopover(anchor, html);
  p.addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'close' && !btn.classList.contains('confirm')) {
      btn.classList.add('confirm');
      btn.lastChild.textContent = b.lv.type === 'channel' ? `Tap again to leave ${bufLabel(b)}` : 'Tap again to close';
      return;
    }
    closePopover();
    if (act === 'pin') togglePin(b);
    else if (act === 'notify') setNotifyLevel(b, btn.dataset.lvl);
    else if (act === 'up') moveBuffer(b, -1);
    else if (act === 'down') moveBuffer(b, 1);
    else if (act === 'read') markBufferRead(b);
    else if (act === 'reset') resetOrder(g.key);
    else if (act === 'close') sendInput(b, '/buffer close');
  });
}

// Message menu: right-click, or long-press on touch screens.
function openMessageMenu(row) {
  const b = activeBuf();
  const l = b?.lines.find(x => String(x.id) === row.dataset.id);
  if (!l) return;
  const c = classify(l);
  const text = stripAnsi(l.message);
  const who = c.nick || stripAnsi(l.prefix).replace(/^[~&@%+]/, '').trim();
  const quote = c.kind === 'action' ? `* ${who} ${text}` : who && c.kind === 'msg' ? `<${who}> ${text}` : text;
  const links = text.match(/\bhttps?:\/\/[^\s<>"'`]+/g) || [];
  const canReply = (c.kind === 'msg' || c.kind === 'action') && c.nick && !c.self && b.lv.type === 'channel';
  let html = `<div class="pop-h"><div style="min-width:0"><b>${esc(who || 'Message')}</b><small>${esc(parseDate(l.date).toLocaleString())}</small></div></div>`;
  if (canReply) html += `<button class="pop-i" data-act="reply">${ico('msg')}Reply to ${esc(c.nick)}</button>`;
  if (text) html += `<button class="pop-i" data-act="quote">${ico('quote')}Quote</button>` +
    `<button class="pop-i" data-act="copy">${ico('copy')}Copy text</button>`;
  if (links.length) html += `<button class="pop-i" data-act="link">${ico('link')}Copy link${links.length > 1 ? 's' : ''}</button>`;
  row.classList.add('menu-on');
  const p = openPopover(row.querySelector('.tx') || row, html);
  new MutationObserver((_, o) => { if (!p.isConnected) { row.classList.remove('menu-on'); o.disconnect(); } }).observe(document.body, { childList: true });
  p.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    closePopover();
    if (act === 'reply') insertMention(c.nick);
    else if (act === 'quote') insertQuote(quote);
    else if (act === 'copy') copyText(text);
    else if (act === 'link') copyText(links.join('\n'));
  });
}
// The quote goes on its own line above whatever is being written.
function insertQuote(q) {
  const inp = $('#input');
  inp.value = `> ${q}\n` + inp.value;
  inp.focus();
  inp.selectionStart = inp.selectionEnd = inp.value.length;
  saveDraft(activeBuf(), inp.value);
  autosize(); updateSendBtn();
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); }
  catch {
    const ta = Object.assign(document.createElement('textarea'), { value: t });
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove();
    if (!ok) { toast('Could not copy to the clipboard', { error: true }); return; }
  }
  toast('Copied');
}

function insertMention(nick) {
  const inp = $('#input');
  if (!inp.value.trim()) inp.value = nick + ': ';
  else inp.value = inp.value.replace(/\s*$/, ' ') + nick + ' ';
  inp.focus();
  inp.selectionStart = inp.selectionEnd = inp.value.length;
  autosize(); updateSendBtn();
}

function openJoinPopover(anchor, serverBuf) {
  const p = openPopover(anchor, `<form><label for="joinIn">Join a channel on ${esc(serverBuf.lv.server || serverBuf.short_name)}</label>` +
    `<input id="joinIn" class="input" placeholder="#channel" autocomplete="off" spellcheck="false"><button class="btn primary" type="submit">Join</button></form>` +
    `<button class="pop-i" type="button" data-browse-channels ${S.connected ? '' : 'disabled'}>${ico('hash')}Browse channels on this network</button>`);
  $('[data-browse-channels]', p).addEventListener('click', () => { closePopover(); openChannelList(serverBuf); });
  const inp = $('#joinIn', p);
  inp.focus();
  $('form', p).addEventListener('submit', e => {
    e.preventDefault();
    const ch = inp.value.trim();
    if (!ch) return;
    closePopover();
    const cmd = '/join ' + ch;
    sendInput(serverBuf, cmd);
    noteSwitchIntent(serverBuf, cmd);
  });
}
