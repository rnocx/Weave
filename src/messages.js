/* ═══════════════════════════════════════════════════════════════════════════
   Rendering — messages
   ═══════════════════════════════════════════════════════════════════════════ */
let timeFmt = null, dayFmt = null;
function fmtTime(d) {
  if (!timeFmt) timeFmt = new Intl.DateTimeFormat([], {
    hour: '2-digit', minute: '2-digit', second: settings.clock === '24s' ? '2-digit' : undefined, hour12: settings.clock === '12',
  });
  return timeFmt.format(d);
}
function fmtDay(d) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const diff = Math.round((today - x) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (!dayFmt) dayFmt = new Intl.DateTimeFormat([], { weekday: 'long', month: 'long', day: 'numeric' });
  const s = dayFmt.format(d);
  return x.getFullYear() === today.getFullYear() ? s : s + ', ' + x.getFullYear();
}
const parseDate = s => new Date(typeof s === 'string' ? s.replace(/(\.\d{3})\d+/, '$1') : s);
const dayKey = d => d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();

const EVENT_TAGS = { irc_join: 'join', irc_part: 'part', irc_quit: 'part', irc_kick: 'part', irc_nick: 'misc', irc_mode: 'misc', irc_topic: 'misc', irc_invite: 'misc' };
function classify(l) {
  const tags = l.tags || [];
  let nick = null, ev = null, action = false, notice = false, privmsg = false, self = false, prefixNick = false;
  for (const t of tags) {
    if (t.startsWith('nick_')) nick = t.slice(5);
    else if (EVENT_TAGS[t]) ev = EVENT_TAGS[t];
    else if (t === 'irc_action') action = true;
    else if (t === 'irc_notice') notice = true;
    else if (t === 'irc_privmsg') privmsg = true;
    else if (t === 'self_msg') self = true;
    else if (t.startsWith('prefix_nick')) prefixNick = true;
  }
  if (action) return { kind: 'action', nick, self };
  if (ev) return { kind: 'event', ev, nick };
  if (privmsg || notice || prefixNick) return { kind: 'msg', nick, notice, self };
  return { kind: 'sys' };
}
const EV_ICON = { join: 'arrowR', part: 'arrowL', misc: 'dot' };

function newCtx(b) { return { buf: b, day: null, nick: null, date: 0, marker: false, markerDone: false, art: new Set(), draw: null }; }

// ASCII art arrives as a burst of lines from one sender. Judging each line on
// its own misses the plain, blank and box-drawing lines in between, which then
// render as ordinary chat rows with gaps. So decide per run: consecutive
// messages from one nick, no more than ART_GAP_MS apart.
const ART_GAP_MS = 3000;
const ART_CHARS = /[\u2500-\u259f\u25a0-\u25ff\u2800-\u28ff]/;   // box drawing, blocks, shapes, braille
const artStrong = l => isAnsiArt(l.message) || ART_CHARS.test(stripAnsi(l.message || ''));
function artSymbolic(text) {
  const t = text.replace(/\s/g, '');
  return t.length <= 120 && t.replace(/[\p{L}\p{N}]/gu, '').length / t.length >= .4;
}
const artProse = text => (text.match(/\p{L}{3,}/gu) || []).length >= 3 && !/ {2,}/.test(text);
function artRun(run, art) {
  const texts = run.map(l => stripAnsi(l.message || ''));
  if (run.some(artStrong)) {
    let s = 0, e = run.length - 1;   // a sentence before or after the art stays a normal row
    while (s < e && !artStrong(run[s]) && artProse(texts[s])) s++;
    while (e > s && !artStrong(run[e]) && artProse(texts[e])) e--;
    for (let i = s; i <= e; i++) art.add(run[i].id);
    return;
  }
  const filled = texts.filter(t => t.trim());
  if (run.length >= 3 && filled.length >= 3 && filled.filter(artSymbolic).length >= filled.length * .7) run.forEach(l => art.add(l.id));
}
// Ids of the lines that belong to ASCII art in `lines`.
function artLines(lines) {
  const art = new Set();
  let run = [], nick = null, last = 0;
  const flush = () => { if (run.length) artRun(run, art); run = []; };
  for (const l of lines) {
    const c = l.tags ? classify(l) : { kind: 'sys' };
    const t = +parseDate(l.date);
    if (c.kind !== 'msg' || !c.nick || c.nick !== nick || t - last > ART_GAP_MS) flush();
    if (c.kind === 'msg' && c.nick) { run.push(l); nick = c.nick; last = t; } else nick = null;
  }
  flush();
  return art;
}
// A drawing gets one nick and time, above its first row. Call for every message
// row in order: ctx.draw holds the art row just above, if there is one.
function artStart(ctx, l, c, art, cont) {
  const prev = ctx.draw, d = parseDate(l.date), day = dayKey(d);
  ctx.draw = art && c.kind === 'msg' ? { nick: c.nick, date: +d, day } : null;
  return !!ctx.draw && !cont && !(prev && prev.nick === c.nick && prev.day === day && d - prev.date < 5 * 60000);
}
// Redo the headers after rows on screen turned into art or back.
function redoArtStarts(ctx, box) {
  const lines = new Map(ctx.buf.lines.map(l => [String(l.id), l]));
  ctx.draw = null;
  for (const row of $$('.row[data-id]', box)) {
    const l = lines.get(row.dataset.id);
    if (l) row.classList.toggle('art-start', artStart(ctx, l, classify(l), row.classList.contains('irc-art'), row.classList.contains('cont')));
  }
}

let messageMeasure;
function fitMessageColumns(b = activeBuf(), lines = b?.lines.slice(b.renderStart), growOnly = false) {
  const box = $('#msgs');
  if (!b || b.type === 'free') return false;
  messageMeasure ||= document.createElement('canvas').getContext('2d');
  const style = getComputedStyle(box);
  messageMeasure.font = `650 ${style.fontSize} ${style.fontFamily}`;
  let width = 18; // Event icons must also fit in the prefix column.
  const prefixes = new Set();
  for (const line of lines || []) {
    if (!shownLine(b, line)) continue;
    const kind = classify(line).kind;
    if (kind === 'msg' || kind === 'sys') prefixes.add(stripAnsi(line.prefix));
  }
  for (const prefix of prefixes) width = Math.max(width, messageMeasure.measureText(prefix).width);
  const cap = Math.min(160, box.clientWidth * .25);
  width = Math.ceil(Math.min(cap, width + 2));
  if (growOnly) width = Math.max(width, parseFloat(box.style.getPropertyValue('--nick-w')) || 0);
  const nickWidth = width + 'px';
  const timeFont = cssVar('--font-ui');
  messageMeasure.font = `400 ${parseFloat(style.fontSize) * .76}px ${timeFont}`;
  // Include the selected clock format; seconds and AM/PM need more room.
  const timeWidth = Math.ceil(messageMeasure.measureText(fmtTime(new Date(2026, 0, 1, 23, 58, 58))).width + 2) + 'px';
  const changed = box.style.getPropertyValue('--nick-w') !== nickWidth || box.style.getPropertyValue('--ts-w') !== timeWidth;
  box.style.setProperty('--nick-w', nickWidth);
  box.style.setProperty('--ts-w', timeWidth);
  return changed;
}

function lineHtml(ctx, l) {
  const b = ctx.buf;
  if (b.type === 'free') {
    const scriptRow = isScriptBuffer(b) && scriptListCount(b) != null && l.y >= 0 && l.y < scriptListCount(b);
    const actionRow = scriptRow || (isChannelList(b) && !!channelListRow(l));
    return `<div class="row free${b.lv.plugin === 'fset' || actionRow ? ' clickable' : ''}" data-y="${esc(l.y)}"${actionRow ? ' role="button" tabindex="0" aria-pressed="false"' : ''}>${renderAnsi(l.message, { links: !isChannelList(b) }) || '&nbsp;'}</div>`;
  }
  let html = '';
  // Read marker goes before the first visible line after the last-read one.
  if (ctx.marker && !ctx.markerDone) { html += `<div class="marker">New</div>`; ctx.markerDone = true; }
  const d = parseDate(l.date);
  const dk = dayKey(d);
  if (dk !== ctx.day) {
    html += `<div class="day">${esc(fmtDay(d))}</div>`;
    ctx.day = dk; ctx.nick = null;
  }
  const c = classify(l);
  const ts = `<span class="ts" title="${esc(d.toLocaleString())}">${esc(fmtTime(d))}</span>`;
  let cls = 'row';
  if (l.highlight) cls += ' hl';
  const art = ctx.art.has(l.id);
  if (art) cls += ' irc-art';
  let pf, tx = renderAnsi(l.message, { terminal: art, links: !art });
  if (art && !stripAnsi(l.message || '')) tx = '&nbsp;';   // keep blank rows of art as tall as the rest
  if (c.kind === 'msg') {
    const cont = settings.groupMessages && !c.notice && ctx.nick && ctx.nick === c.nick && d - ctx.date < 5 * 60000;
    cls += cont ? ' cont' : ' first';
    if (c.self) cls += ' self';
    if (c.notice) cls += ' notice';
    learnNickColor(c.nick, l.prefix);
    const offline = offlineNickColor(b, c.nick);
    pf = cont ? '' : `<span class="nick${offline ? ' offline' : ''}" data-nick="${esc(c.nick || '')}"${offline ? ' title="Not in this channel"' : ''}>${renderAnsi(l.prefix, { links: false, foreground: offline, foregroundStyle: offline ? ansiStyle(NICK_STYLE.ansi) : null })}</span>`;
    ctx.nick = c.notice ? null : c.nick;
    ctx.date = +d;
  } else {
    ctx.nick = null;
    if (c.kind === 'action') {
      cls += ' act first'; pf = '<span>•</span>';
      const offline = offlineNickColor(b, c.nick);
      if (offline) tx = renderAnsi(l.message, { foreground: offline, foregroundNick: c.nick, foregroundStyle: ansiStyle(NICK_STYLE.ansi) });
    }
    else if (c.kind === 'event') { cls += ' ev'; pf = `<span class="ev-ico ev-${c.ev}">${ico(EV_ICON[c.ev])}</span>`; }
    else { cls += ' sys first'; pf = renderAnsi(l.prefix, { links: false }); }
  }
  if (artStart(ctx, l, c, art, cls.includes(' cont'))) cls += ' art-start';
  return html + `<div class="${cls}" data-id="${esc(l.id)}">${ts}<span class="pf">${pf}</span><span class="tx">${tx}</span></div>`;
}

function renderMessages({ follow = false, anchor = null } = {}) {
  const box = $('#msgs');
  const b = activeBuf();
  if (!b) return renderEmpty();
  const ctx = newCtx(b);
  if (b.type !== 'free') ctx.art = artLines(b.lines);
  box.classList.toggle('free-view', b.type === 'free');   // tool buffers scroll sideways (aligned columns)
  const lines = b.type === 'free' ? [...b.lines].sort((x, y) => x.y - y.y) : b.lines;
  const markerId = b.lastReadId;
  const markerIdx = b.firstLineUnread ? 0 : markerId != null ? lines.findIndex(l => l.id > markerId) : -1;
  let useMarker = markerIdx >= 0;
  // Render only the newest `renderCount` visible messages (plus the read
  // marker if it's further back); scrolling up reveals more. When following
  // the bottom the window isn't stretched back to the marker.
  let start = 0;
  if (b.type !== 'free') {
    for (let i = lines.length - 1, n = 0; i >= 0; i--) {
      if (shownLine(b, lines[i]) && ++n > b.renderCount) { start = i + 1; break; }
    }
    if (useMarker && markerIdx < start) {
      if (follow) useMarker = false;   // else "New" would land on the first rendered line
      else start = Math.max(0, markerIdx - 5);
    }
    // Keep the message being read, even after newer lines pushed it out. The
    // count has to grow too, or loadOlder() would make no progress.
    const at = !follow && anchor ? lines.findIndex(l => String(l.id) === anchor.id) : -1;
    if (at >= 0 && at < start) {
      start = Math.max(0, at - 50);
      b.renderCount = Math.max(b.renderCount, lines.slice(start).filter(l => shownLine(b, l)).length);
    }
  }
  b.renderStart = start;
  let html = '';
  if (b.type !== 'free') {
    html += start > 0 || b.hasMore
      ? `<div class="history-top" id="historyTop"><button class="btn" type="button" data-more>Load older messages</button></div>`
      : (lines.length && !b.lazy ? `<div class="history-top">Beginning of history</div>` : '');
  }
  for (let i = start; i < lines.length; i++) {
    const l = lines[i];
    if (useMarker && i >= markerIdx) ctx.marker = true;
    if (!shownLine(b, l)) continue;
    html += lineHtml(ctx, l);
  }
  if (S.search?.only && S.search.q && !S.search.hits.length) html += `<div class="search-empty">No matching messages in the loaded history.</div>`;
  if (!lines.length && !b.whoisResults?.length) html += `<div class="buf-empty"><div class="big">${ico(b.lv.type === 'private' ? 'msg' : 'hash')}</div><h3>${esc(b.short_name || b.name)}</h3><div>No messages yet.</div></div>`;
  html += whoisResultsHtml(b);
  box.innerHTML = html;
  fitMessageColumns(b, lines.slice(start));
  if (S.search?.q) highlightHits();
  S.ctx = ctx;
  S.pinned = true;
  S.newCount = 0;
  if (b.type === 'free') {   // tool buffers (fset, script…) read top-down
    S.pinned = false;
    box.scrollTop = 0;
    revealFreeSelection();
    updateJump();
    return;
  }
  updateJump();
  const mk = !follow && useMarker && $('.marker', box);
  if (mk && mk.offsetTop < box.scrollHeight - box.clientHeight) {
    // Put the "New" marker near the top if there's a lot of unread text.
    box.scrollTop = Math.max(0, mk.offsetTop - box.clientHeight * 0.3);
    S.pinned = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    if (!S.pinned) updateJump();
  } else box.scrollTop = box.scrollHeight;
}

let rerenderRaf = 0;
function scheduleRerender() {
  if (rerenderRaf) return;
  rerenderRaf = requestAnimationFrame(() => {
    rerenderRaf = 0;
    const box = $('#msgs');
    if (activeBuf()?.type === 'free') {   // one line per row: keep the scroll offset
      const top = box.scrollTop;
      renderMessages();
      box.scrollTop = top;
      revealFreeSelection();
      return;
    }
    rerenderKeepingPosition();
  });
}

function appendLine(l) {
  const b = activeBuf();
  if (!b || !S.ctx || S.ctx.buf !== b) return renderMessages();
  if (!shownLine(b, l)) return;
  const box = $('#msgs');
  const empty = $('.buf-empty', box);
  if (empty) empty.remove();
  if (S.awayMarker) {
    $$('.marker', box).forEach(m => m.remove());
    S.ctx.marker = true; S.ctx.markerDone = false;
    S.awayMarker = false;
  }
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  const isHit = !!(S.search?.q && lineMatches(l, S.search.q));
  if (isHit) S.search.hits.push(l.id);
  const anchor = captureScrollAnchor();
  // A new line can turn the run before it into art: restyle those rows.
  // Start the tail on a run boundary, or a cut-off run can lose its art rows.
  const sender = t => { const c = t?.tags && classify(t); return c?.kind === 'msg' && c.nick; };
  let from = Math.max(0, b.lines.length - 60), restyled = false;
  while (from > 0 && sender(b.lines[from]) && sender(b.lines[from - 1]) === sender(b.lines[from])
    && parseDate(b.lines[from].date) - parseDate(b.lines[from - 1].date) <= ART_GAP_MS) from--;
  const tail = b.lines.slice(from), art = artLines(tail);
  for (const t of tail) {
    const row = t !== l && art.has(t.id) !== S.ctx.art.has(t.id) && box.querySelector(`.row[data-id="${CSS.escape(String(t.id))}"]`);
    if (!row) continue;
    restyled = true;
    row.classList.toggle('irc-art', art.has(t.id));
    $('.tx', row).innerHTML = art.has(t.id) ? (stripAnsi(t.message || '') ? renderAnsi(t.message, { terminal: true, links: false }) : '&nbsp;') : renderAnsi(t.message, { links: true });
  }
  for (const t of tail) art.has(t.id) ? S.ctx.art.add(t.id) : S.ctx.art.delete(t.id);
  if (restyled) redoArtStarts(S.ctx, box);
  box.insertAdjacentHTML('beforeend', lineHtml(S.ctx, l));
  if (fitMessageColumns(b, [l], true)) restoreScrollAnchor(anchor);
  if (isHit) { markRow(box.lastElementChild, S.search.q); updateSearchUI(); }
  // Keep the DOM bounded on busy buffers: re-window once it has grown well
  // past the render window (only while following the bottom).
  const canFollow = S.pinned || (atBottom && (!b.savedAnchor || b.lazy));
  const canCatchUp = !b.lazy && !document.hidden;
  if (canFollow && box.childElementCount > b.renderCount * 1.6 + 50) { if (canCatchUp) catchUpBuffer(b); renderMessages({ follow: true }); return; }
  if (canFollow) { box.scrollTop = box.scrollHeight; S.pinned = true; if (canCatchUp) catchUpBuffer(b); }
  else { S.newCount++; updateJump(); }
}

// Remember which message is at the top of the view, re-render, and scroll
// back to it — so changing a setting doesn't throw you to the bottom.
function captureScrollAnchor() {
  const box = $('#msgs');
  if (S.pinned) return null;
  const top = box.getBoundingClientRect().top;
  for (const r of box.querySelectorAll('.row[data-id]')) {
    const rr = r.getBoundingClientRect();
    if (rr.bottom > top) return { id: r.dataset.id, off: rr.top - top, h: rr.height };
  }
  return null;
}
function restoreScrollAnchor(a) {
  if (!a) return;
  const box = $('#msgs');
  let r = box.querySelector(`.row[data-id="${CSS.escape(a.id)}"]`), share = a.h ? a.off / a.h : null;
  if (!r) {   // hidden since: line ids only grow, so take the next one
    const rows = [...box.querySelectorAll('.row[data-id]')];
    r = rows.find(row => Number(row.dataset.id) > Number(a.id)) || rows.at(-1);
    if (!r) return;
    share = 0;
  }
  // Keep the same share of that message visible, even if its height changed
  // (e.g. denser layout), rather than the same pixel offset.
  const rr = r.getBoundingClientRect();
  const off = share == null ? a.off : share * rr.height;
  // Round towards the anchor: rounding the other way lets the previous
  // message peek in by a pixel and become the top one.
  box.scrollTop = Math.ceil(box.scrollTop + rr.top - box.getBoundingClientRect().top - off);
  S.pinned = false;
  updateJump();
}

function rerenderKeepingPosition() {
  const pinned = S.pinned;
  const anchor = captureScrollAnchor();
  renderMessages({ follow: pinned, anchor });
  restoreScrollAnchor(anchor);
}

async function loadOlder() {
  const b = activeBuf();
  if (!b || b.loadingMore) return;
  // Older lines already in memory: just render more of them.
  if (b.renderStart > 0) { b.renderCount += RENDER_WINDOW; rerenderKeepingPosition(); return; }
  if (b.lazy) { await ensureLoaded(b); return; }
  if (!b.hasMore || !S.connected) return;
  const top = $('#historyTop');
  if (top) {
    // Swapping the button for a spinner must not shrink the scroll content.
    top.style.minHeight = top.offsetHeight + 'px';
    top.innerHTML = '<span class="spinner"></span>';
  }
  try {
    await fetchOlderLines(b);
    if (b.id === S.active) { refreshSearchHits(b); rerenderKeepingPosition(); if (S.search) updateSearchUI(); }
  } catch (e) {
    toast('Could not load history: ' + e.message, { error: true });
    if (top) top.innerHTML = '<button class="btn" type="button" data-more>Load older messages</button>';
  }
}

// Fetch the next chunk of older lines from the relay into b.lines (no rendering).
async function fetchOlderLines(b) {
  if (b.loadingMore || !b.hasMore || !S.connected) return 0;
  b.loadingMore = true;
  try {
    const want = Math.max(b.fetched, historyCount(b, b.lines)) + MORE_LINES;
    const r = await request('GET', `/api/buffers/${b.id}/lines?lines=-${want}&colors=ansi${historyFilterParam(b)}`);
    const got = r.body || [];
    const firstId = b.lines.length ? b.lines[0].id : Infinity;
    const older = got.filter(l => l.id < firstId);
    b.lines = older.concat(b.lines);
    b.fetched = want;
    b.hasMore = hasOlderHistory(b, got, want);
    b.renderCount += older.length;
    return older.length;
  } finally { b.loadingMore = false; }
}

function updateJump() {
  const j = $('#jump');
  const show = !S.pinned && activeBuf()?.type !== 'free';
  j.hidden = !show;
  if (show) j.querySelector('span').textContent = S.newCount ? `${S.newCount} new message${S.newCount === 1 ? '' : 's'}` : 'Jump to latest';
}

/* ═══════════════════════════════════════════════════════════════════════════
   Search within a buffer (#21) — case-insensitive, over nick + message text
   of the loaded history. Matches are highlighted in place; "Only matches"
   hides everything else; "Search older" pulls more history from the relay.
   ═══════════════════════════════════════════════════════════════════════════ */
const lineText = l => stripAnsi(`${l.prefix || ''} ${l.message || ''}`).toLowerCase();
const lineMatches = (l, q) => lineText(l).includes(q);

// Whether a line is rendered: WeeChat's filters, plus "Only matches" while searching.
function shownLine(b, l) {
  if (!isVisibleLine(b, l)) return false;
  const q = S.search?.q;
  return !(q && S.search.only && !lineMatches(l, q));
}

function openSearch() {
  const b = activeBuf();
  if (!b || b.type === 'free') return;
  if (!S.search) S.search = { q: '', only: false, hits: [], idx: -1 };
  $('#searchBar').hidden = false;
  $('#btnSearch').classList.add('on');
  const inp = $('#searchInput');
  inp.focus();
  inp.select();
  updateSearchUI();
}

function closeSearch({ render = true } = {}) {
  if (!S.search && $('#searchBar').hidden) return;
  const hadQuery = !!S.search?.q;
  S.search = null;
  $('#searchBar').hidden = true;
  $('#searchInput').value = '';
  $('#btnSearch').classList.remove('on');
  if (render && hadQuery && activeBuf()) rerenderKeepingPosition();
  if (render && !matchMedia('(hover: none)').matches) $('#input').focus({ preventScroll: true });
}

function computeHits(b, q) { return b.lines.filter(l => isVisibleLine(b, l) && lineMatches(l, q)).map(l => l.id); }

// More history arrived while searching (scroll-up, first load): recount,
// keeping the current match selected.
function refreshSearchHits(b) {
  const s = S.search;
  if (!s?.q || b.id !== S.active) return;
  const keep = s.hits[s.idx];
  s.hits = computeHits(b, s.q);
  const i = s.hits.indexOf(keep);
  s.idx = i >= 0 ? i : s.hits.length - 1;
}

function runSearch() {
  const b = activeBuf();
  if (!b || !S.search) return;
  const q = $('#searchInput').value.trim().toLowerCase();
  S.search.q = q;
  S.search.hits = q ? computeHits(b, q) : [];
  S.search.idx = S.search.hits.length - 1;   // start at the newest match
  rerenderKeepingPosition();
  if (S.search.idx >= 0) goToHit(S.search.idx); else updateSearchUI();
}

// Scroll to match i (0 = oldest), widening the render window if needed.
function goToHit(i) {
  const b = activeBuf(), s = S.search;
  if (!b || !s || !s.hits.length) return updateSearchUI();
  s.idx = (i + s.hits.length) % s.hits.length;
  const id = String(s.hits[s.idx]);
  let row = $(`#msgs .row[data-id="${CSS.escape(id)}"]`);
  if (!row) {
    const at = b.lines.findIndex(l => String(l.id) === id);
    let n = 0;
    for (let k = Math.max(0, at); k < b.lines.length; k++) if (shownLine(b, b.lines[k])) n++;
    b.renderCount = Math.max(b.renderCount, n + 20);
    renderMessages();
    row = $(`#msgs .row[data-id="${CSS.escape(id)}"]`);
  }
  $$('#msgs .row.hit-current').forEach(r => r.classList.remove('hit-current'));
  if (row) {
    row.classList.add('hit-current');
    const box = $('#msgs');
    row.scrollIntoView({ block: 'center' });
    S.pinned = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    updateJump();
  }
  updateSearchUI();
}

function markRow(row, q) {
  if (!row?.classList.contains('row')) return;
  row.classList.add('hit');
  for (const el of row.querySelectorAll('.pf, .tx')) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const text = node.nodeValue, lower = text.toLowerCase();
      let i = lower.indexOf(q);
      if (i < 0) continue;
      const frag = document.createDocumentFragment();
      let last = 0;
      while (i >= 0) {
        frag.append(text.slice(last, i));
        const m = document.createElement('mark');
        m.className = 'hl-q';
        m.textContent = text.slice(i, i + q.length);
        frag.append(m);
        last = i + q.length;
        i = lower.indexOf(q, last);
      }
      frag.append(text.slice(last));
      node.replaceWith(frag);
    }
  }
}

function highlightHits() {
  const s = S.search;
  if (!s?.q) return;
  const hits = new Set(s.hits.map(String));
  for (const row of $$('#msgs .row[data-id]')) if (hits.has(row.dataset.id)) markRow(row, s.q);
  const cur = s.hits[s.idx];
  if (cur != null) $(`#msgs .row[data-id="${CSS.escape(String(cur))}"]`)?.classList.add('hit-current');
}

function updateSearchUI() {
  const s = S.search, b = activeBuf();
  const n = s?.hits.length || 0;
  $('#searchCount').textContent = !s?.q ? '' : n ? `${s.idx + 1} of ${n}` : 'No matches';
  $('#searchPrev').disabled = $('#searchNext').disabled = n === 0;
  $('#searchOnly').setAttribute('aria-pressed', String(!!s?.only));
  $('#searchMore').hidden = !(s?.q && b && (b.hasMore || b.lazy) && b.lines.length < MAX_LINES);
}

// Pull up to ~1,200 more lines of history from the relay and search again.
async function searchOlder() {
  const b = activeBuf(), btn = $('#searchMore');
  if (!b || btn.disabled || !S.search) return;
  btn.disabled = true;
  btn.textContent = 'Searching…';
  try {
    if (b.lazy) await ensureLoaded(b);
    for (let k = 0; k < 4 && b.hasMore && b.lines.length < MAX_LINES; k++) await fetchOlderLines(b);
  } catch (e) { toast('Could not load history: ' + e.message, { error: true }); }
  btn.disabled = false;
  btn.textContent = 'Search older';
  if (!S.search || activeBuf() !== b) return;
  refreshSearchHits(b);
  rerenderKeepingPosition();
  if (S.search.idx >= 0) goToHit(S.search.idx); else updateSearchUI();
}
