/* ═══════════════════════════════════════════════════════════════════════════
   Wiring
   ═══════════════════════════════════════════════════════════════════════════ */
const isLoopback = host => /^(localhost|127\.|\[?::1\]?$)/i.test(String(host));

// Public mode: show the privacy note and the relay-owner checklist, with the
// allowed-origins command for this page's own address.
function setupPublicConnect() {
  if (!PUBLIC) return;
  $('#cTagline').textContent = 'Connect to your own WeeChat relay';
  $('#cPrivacy').hidden = false;
  $('#personalSetup').hidden = true;
  $('#publicSetup').hidden = false;
  const origin = /^https?:$/.test(location.protocol) ? location.origin : 'https://weave.example.com';
  const re = '^' + origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$';
  $('#originCmd').textContent = `/set relay.network.websocket_allowed_origins "${re}"`;
  const links = [];
  if (CONFIG.sourceUrl) links.push(`<a href="${esc(CONFIG.sourceUrl)}" target="_blank" rel="noopener noreferrer">${ico('github', 'i-sm')} GitHub</a>`);
  if (CONFIG.downloadUrl) links.push(`<a href="${esc(CONFIG.downloadUrl)}" download>Download Weave</a> to host it yourself or open it locally`);
  if (links.length) { $('#publicLinks').innerHTML = links.join(' · '); $('#publicLinks').hidden = false; }
}

// Public mode: fill in host and port only if a WeeChat relay actually answers
// at this page's own address (POST /api/handshake needs no auth). Otherwise
// the fields stay empty for the user's own relay.
async function detectOwnRelay() {
  if (!/^https?:$/.test(location.protocol)) return;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 3000);
    const res = await fetch(location.origin + '/api/handshake', {
      method: 'POST', signal: ctl.signal,
      body: JSON.stringify({ password_hash_algo: ['pbkdf2+sha512', 'pbkdf2+sha256', 'sha512', 'sha256', 'plain'] }),
    });
    clearTimeout(t);
    if (!res.ok) return;
    const hs = await res.json();
    if (!hs || !('password_hash_algo' in hs)) return;
  } catch { return; }
  if ($('#cHost').value || $('#cPort').value) return;   // the user has started typing
  $('#cHost').value = location.hostname;
  $('#cPort').value = location.port || (location.protocol === 'https:' ? '443' : '80');
  $('#cTls').checked = location.protocol === 'https:';
  if (document.activeElement === $('#cHost')) $('#cPass').focus();
}

function readConnectForm() {
  return {
    host: $('#cHost').value.trim(),
    port: $('#cPort').value.trim(),
    password: $('#cPass').value,
    tls: $('#cTls').checked,
    remember: $('#cRemember').checked,
    auto: $('#cAuto').checked,
    path: $('#cPath').value.trim() || '/api',
    auth: $('#cAuth').value,
    totpEnabled: $('#cTotpEnabled').checked,
    totp: $('#cTotp').value.trim(),
  };
}

// Sidebar width: drag its right edge (or focus it and use the arrow keys);
// double-click resets. Kept per browser, like the buffer order.
const SIDE_MIN = 140, SIDE_MAX = 480, SIDE_NARROW = 200;
function initSideResize() {
  const handle = $('#sideResize'), app = $('#chatScreen');
  const root = document.documentElement;
  const apply = w => {
    const px = w == null ? null : Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, w)));
    if (px == null) root.style.removeProperty('--side-w'); else root.style.setProperty('--side-w', px + 'px');
    $('#sidebar').classList.toggle('narrow', px != null && px < SIDE_NARROW);   // drops what no longer fits
  };
  const current = () => $('#sidebar').getBoundingClientRect().width;
  const save = () => store.set('sideW', Math.round(current()));
  apply(store.get('sideW', null));

  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX, startW = current();
    handle.classList.add('dragging');
    app.classList.add('resizing');
    const move = ev => apply(startW + ev.clientX - startX);
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.classList.remove('dragging');
      app.classList.remove('resizing');
      save();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end, { once: true });
    handle.addEventListener('pointercancel', end, { once: true });
  });
  handle.addEventListener('dblclick', () => { apply(null); store.del('sideW'); });
  handle.addEventListener('keydown', e => {
    const step = e.shiftKey ? 48 : 16;
    if (e.key === 'ArrowLeft') apply(current() - step);
    else if (e.key === 'ArrowRight') apply(current() + step);
    else return;
    e.preventDefault();
    save();
  });
}

function init() {
  initConnectionDetails();
  initRecentUploads();
  initIrcTools();
  initOtr();
  hydrateIcons();
  applySettings({ rerender: false });
  saveHistory();
  darkMQ.addEventListener('change', () => { if (settings.theme === 'system') applySettings(); });
  renderAbout();
  setupPublicConnect();

  // Connect form
  const saved = store.get('conn', null);
  const defHost = PUBLIC ? '' : location.hostname || 'localhost';
  const defPort = location.protocol === 'https:' ? (location.port || '443') : '9000';
  $('#cHost').value = saved?.host ?? defHost;
  $('#cPort').value = saved?.port ?? (PUBLIC ? '' : defPort);
  $('#cTls').checked = saved?.tls ?? (PUBLIC || location.protocol === 'https:');
  $('#cPath').value = saved?.path ?? '/api';
  $('#cAuth').value = saved?.auth ?? 'auto';
  $('#cTotpEnabled').checked = !!saved?.totpEnabled;
  const updateTotpForm = () => {
    const enabled = $('#cTotpEnabled').checked;
    $('#cTotpField').hidden = !enabled;
    $('#cTotp').required = enabled;
    $('#cTotp').disabled = !enabled;
    $('#cAuto').disabled = enabled;
    if (enabled) $('#cAuto').checked = false;
    else $('#cTotp').value = '';
  };
  $('#cTotpEnabled').addEventListener('change', updateTotpForm);
  updateTotpForm();
  $('#cRemember').checked = !!saved?.remember;
  $('#cAuto').checked = !!saved?.auto;
  if (nativeSecrets?.label) $('#cRemember').nextElementSibling.nextElementSibling.textContent = nativeSecrets.label;

  $('#cPassToggle').addEventListener('click', () => {
    const p = $('#cPass'); const show = p.type === 'password';
    p.type = show ? 'text' : 'password';
    $('#cPassToggle').textContent = show ? 'Hide' : 'Show';
  });
  $('#connectForm').addEventListener('submit', e => {
    e.preventDefault();
    const cfg = readConnectForm();
    $('#cError').hidden = true;
    if (!cfg.host) { $('#cError').textContent = 'Enter the relay host.'; $('#cError').hidden = false; return; }
    if (cfg.port && !/^\d{1,5}$/.test(cfg.port)) { $('#cError').textContent = 'Port must be a number.'; $('#cError').hidden = false; return; }
    const blocked = [1,7,9,11,13,15,17,19,20,21,22,23,25,37,42,43,53,69,77,79,87,95,101,102,103,104,109,110,111,113,115,117,119,123,135,137,139,143,161,179,389,427,465,512,513,514,515,526,530,531,532,540,548,554,556,563,587,601,636,989,990,993,995,1719,1720,1723,2049,3659,4045,5060,5061,6000,6566,6665,6666,6667,6668,6669,6697,10080];
    if (blocked.includes(+cfg.port)) { $('#cError').textContent = `Browsers refuse to connect to port ${cfg.port}. Use another relay port, e.g. 9000.`; $('#cError').hidden = false; return; }
    if (!cfg.tls && location.protocol === 'https:' && !isLoopback(cfg.host)) { $('#cError').textContent = 'This page uses HTTPS, so browsers only allow secure relays. Turn on "Use TLS (wss://)"; the relay needs a TLS certificate (tls.api, or a proxy in front of it).'; $('#cError').hidden = false; return; }
    setConnecting(true);
    S.everConnected = false;
    S.forcePlain = false;
    S.failures = 0;
    connect(cfg, { userInitiated: true });
  });

  // Sidebar
  initSideResize();
  initNickResize();
  $('#bufList').addEventListener('pointerdown', e => {
    if (e.button === 0 && e.isPrimary && e.target.closest('button')) S.sidebarPress = { id: e.pointerId };
  }, true);
  const releaseSidebarPress = (e, immediate = false) => {
    const press = S.sidebarPress;
    if (!press || (e?.pointerId != null && e.pointerId !== press.id)) return;
    const finish = () => {
      if (S.sidebarPress !== press) return;
      S.sidebarPress = null;
      if (S.sidebarPending && !S.drag) { S.sidebarPending = false; renderSidebar(); }
    };
    // Click follows pointerup. Wait until it has reached the original button.
    if (immediate) finish(); else requestAnimationFrame(finish);
  };
  for (const event of ['pointerup', 'pointercancel']) document.addEventListener(event, releaseSidebarPress, true);
  window.addEventListener('blur', () => releaseSidebarPress(null, true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseSidebarPress(null, true); });
  $('#bufList').addEventListener('click', e => {
    if (S.suppressClick) { S.suppressClick = false; e.preventDefault(); return; }   // the long-press already opened a menu
    if (e.target.closest('[data-markall]')) { markAllRead(); return; }
    const close = e.target.closest('[data-close]');
    if (close) {
      e.stopPropagation();
      const b = S.buffers.get(close.dataset.close);
      if (!b) return;
      // First tap arms, second tap (within 4 s) leaves: the × is easy to hit by accident.
      if (S.closeConfirm?.id === b.id) { S.closeConfirm = null; sendInput(b, '/buffer close'); }
      else {
        S.closeConfirm = { id: b.id };
        clearTimeout(S.closeConfirmTimer);
        S.closeConfirmTimer = setTimeout(() => { S.closeConfirm = null; renderSidebar(); }, 4000);
      }
      renderSidebar();
      return;
    }
    const tog = e.target.closest('[data-toggle]');
    if (tog) {
      const k = tog.dataset.toggle;
      collapsed.has(k) ? collapsed.delete(k) : collapsed.add(k);
      store.set('collapsed', [...collapsed]);
      renderSidebar();
      return;
    }
    const item = e.target.closest('[data-id]');
    if (item) activate(item.dataset.id);
  });
  // Start loading a buffer's history as soon as the pointer is over (or
  // touches) it — usually 100+ ms before the click, which hides the fetch.
  const prefetch = e => {
    const it = e.target.closest('[data-id]');
    const b = it && S.buffers.get(it.dataset.id);
    if (b?.lazy && S.connected) ensureLoaded(b);
  };
  $('#bufList').addEventListener('pointerover', prefetch);
  $('#bufList').addEventListener('pointerdown', prefetch);
  $('#swList').addEventListener('pointerover', e => { const it = e.target.closest('[data-i]'); const b = it && swItems[+it.dataset.i]; if (b?.lazy && S.connected) ensureLoaded(b); });
  // Buffer menu: right-click / keyboard context-menu key, and long-press on touch.
  const bufList = $('#bufList');
  bufList.addEventListener('contextmenu', e => {
    const network = e.target.closest('.grp-name[data-network]');
    if (network) {
      e.preventDefault();
      if (Date.now() - (S.longPressAt || 0) >= 800) openNetworkMenu(network, network.dataset.network);
      return;
    }
    const it = e.target.closest('.buf[data-id]');
    if (!it) return;
    e.preventDefault();
    if (Date.now() - (S.longPressAt || 0) < 800) return;   // Android also fires contextmenu on long-press
    const b = S.buffers.get(it.dataset.id);
    if (b) openBufferMenu(it, b);
  });
  let lp = null;
  const cancelLongPress = () => { if (lp) { clearTimeout(lp.timer); lp = null; } };
  bufList.addEventListener('pointerdown', e => {
    const it = e.target.closest('.buf[data-id], .grp-name[data-network]');
    if (!it || e.pointerType === 'mouse') return;
    cancelLongPress();
    lp = { x: e.clientX, y: e.clientY, timer: setTimeout(() => {
      lp = null;
      const b = S.buffers.get(it.dataset.id), network = it.dataset.network;
      if (!b && !network) return;
      S.longPressAt = Date.now();
      S.suppressClick = true;
      setTimeout(() => { S.suppressClick = false; }, 700);
      navigator.vibrate?.(10);
      if (network) openNetworkMenu(it, network);
      else openBufferMenu(it, b);
    }, 500) };
  });
  bufList.addEventListener('pointermove', e => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) cancelLongPress(); });
  for (const ev of ['pointerup', 'pointercancel', 'scroll']) bufList.addEventListener(ev, cancelLongPress, { passive: true });

  // Drag network headings to move whole groups; buffer rows stay within their
  // network or move into/out of Pinned.
  const clearDropMarks = () => $$('#bufList .drop-before, #bufList .drop-after').forEach(r => r.classList.remove('drop-before', 'drop-after'));
  const dropAllowed = (from, row) => {
    const to = row.dataset.group, b = S.buffers.get(from.id);
    return b && (to === from.group || to === 'pinned' || (from.group === 'pinned' && to === naturalGroupKey(b)));
  };
  bufList.addEventListener('dragstart', e => {
    const network = e.target.closest('.grp-name[data-network]');
    if (network) {
      S.drag = { kind: 'network', group: network.dataset.network };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', network.dataset.network);
      network.closest('.grp').classList.add('dragging');
      return;
    }
    const it = e.target.closest('.buf[data-id]');
    if (!it) return;
    const row = it.closest('.buf-row');
    S.drag = { kind: 'buffer', id: it.dataset.id, group: row.dataset.group };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', S.buffers.get(it.dataset.id)?.name || '');
    row.classList.add('dragging');
  });
  bufList.addEventListener('dragover', e => {
    if (S.drag?.kind === 'network') {
      const group = e.target.closest('.grp[data-group]');
      if (!group?.dataset.group.startsWith('irc:') || group.dataset.group === S.drag.group) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = group.getBoundingClientRect();
      clearDropMarks();
      group.classList.add(e.clientY > rect.top + rect.height / 2 ? 'drop-after' : 'drop-before');
      return;
    }
    const row = e.target.closest('.buf-row');
    if (!S.drag || !row || !dropAllowed(S.drag, row)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const r = row.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    clearDropMarks();
    row.classList.add(after ? 'drop-after' : 'drop-before');
  });
  bufList.addEventListener('drop', e => {
    if (S.drag?.kind === 'network') {
      const group = e.target.closest('.grp[data-group]');
      if (!group?.dataset.group.startsWith('irc:') || group.dataset.group === S.drag.group) return;
      e.preventDefault();
      const from = S.drag.group, after = group.classList.contains('drop-after');
      const keys = buildGroups().filter(g => g.key.startsWith('irc:') && g.key !== from).map(g => g.key);
      keys.splice(keys.indexOf(group.dataset.group) + (after ? 1 : 0), 0, from);
      S.drag = null;
      clearDropMarks();
      setNetworkOrder(keys);
      return;
    }
    const row = e.target.closest('.buf-row');
    if (!S.drag || !row || !dropAllowed(S.drag, row)) return;
    e.preventDefault();
    const after = row.classList.contains('drop-after');
    const dragged = S.buffers.get(S.drag.id), target = S.buffers.get(row.querySelector('.buf').dataset.id);
    const toKey = row.dataset.group;
    S.drag = null;
    if (!dragged || !target || dragged === target) { clearDropMarks(); renderSidebar(); return; }
    const pinIdx = layout.pinned.indexOf(dragged.name);
    if (toKey !== 'pinned' && pinIdx >= 0) layout.pinned.splice(pinIdx, 1);   // dragged out of Pinned: unpin
    const g = buildGroups().find(x => x.key === toKey) || { items: [] };
    const items = g.items.filter(x => x !== dragged);
    const at = items.indexOf(target);
    items.splice(at < 0 ? items.length : at + (after ? 1 : 0), 0, dragged);
    setGroupOrder(toKey, items);
  });
  bufList.addEventListener('dragend', () => {
    S.drag = null;
    releaseSidebarPress();
    clearDropMarks();
    $$('#bufList .dragging').forEach(r => r.classList.remove('dragging'));
    if (S.sidebarPending) { S.sidebarPending = false; renderSidebar(); }
  });
  $('#btnSwitcher').addEventListener('click', openSwitcher);
  $('#btnTheme').addEventListener('click', () => setSetting('theme', effectiveMode() === 'dark' ? 'light' : 'dark'));
  $('#btnSettings').addEventListener('click', () => openSettings());
  $('#btnDisconnect').addEventListener('click', disconnect);
  $('#bannerBtn').addEventListener('click', reconnectNow);
  $('#bannerLogin').addEventListener('click', () => backToLogin(null));

  // Header
  $('#btnMenu').addEventListener('click', () => openDrawer('#sidebar'));
  $('#scrim').addEventListener('click', closeDrawers);
  $('#btnMembers').addEventListener('click', () => {
    if (matchMedia('(min-width: 1081px)').matches) setSetting('nicklist', !settings.nicklist);
    else if ($('#nicklist').classList.contains('open')) closeDrawers();
    else { openDrawer('#nicklist'); $('#btnMembers').classList.add('on'); }
  });
  $('#btnNlClose').addEventListener('click', () => {
    if (matchMedia('(min-width: 1081px)').matches) setSetting('nicklist', false); else closeDrawers();
  });
  $('#btnFilter').addEventListener('click', toggleBufferFilters);
  $('#smartFilterSetting')?.addEventListener('change', e => setSmartFilter(e.target.checked));
  $('#tbTopic').addEventListener('click', e => {
    if (e.target.closest('a')) return;
    const topic = e.currentTarget;
    if (topic.closest('.compact-channel')) openPopover(topic, `<div class="tb-topic-full">${topic.innerHTML}</div>`);
    else topic.classList.add('open');
  });

  // Messages
  const box = $('#msgs');
  box.addEventListener('scroll', () => {
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    if (atBottom !== S.pinned) {
      S.pinned = atBottom;
      if (atBottom) { S.newCount = 0; const b = activeBuf(); if (b && !b.lazy && b.type !== 'free') catchUpBuffer(b); }
      updateJump();
    }
    if (box.scrollTop < 120) { const b = activeBuf(); if (b && (b.renderStart > 0 || b.hasMore) && !b.loadingMore) loadOlder(); }
  }, { passive: true });
  new ResizeObserver(() => { if (S.pinned && activeBuf()?.type !== 'free') box.scrollTop = box.scrollHeight; }).observe(box);
  box.addEventListener('load', e => { if (e.target.tagName === 'IMG' && S.pinned) box.scrollTop = box.scrollHeight; }, true);
  box.addEventListener('click', e => {
    if (e.target.closest('[data-more]')) { loadOlder(); return; }
    const nick = e.target.closest('.nick[data-nick]');
    if (nick && nick.dataset.nick) { openNickMenu(nick, nick.dataset.nick); return; }
    const chan = e.target.closest('.chan-link');
    if (chan) {
      const b = activeBuf(); const name = chan.dataset.chan;
      const ex = [...S.buffers.values()].find(x => x.short_name?.toLowerCase() === name.toLowerCase() && x.lv.server === b?.lv.server);
      if (ex) activate(ex.id); else if (b) { sendInput(b, '/join ' + name); noteSwitchIntent(b, '/join ' + name); }
      return;
    }
    const mb = e.target.closest('.media-btn');
    if (mb) {
      const next = mb.nextElementSibling;
      if (next && next.classList.contains('media')) { next.remove(); mb.classList.remove('on'); }
      else { mb.insertAdjacentHTML('afterend', mediaHtml(mb.dataset.src, mb.dataset.kind)); mb.classList.add('on'); }
      return;
    }
    const fr = e.target.closest('.row.free[data-y]');
    if (fr && activeBuf()?.lv.plugin === 'fset') { fsetClick(activeBuf(), +fr.dataset.y); return; }
    if (fr && isScriptBuffer(activeBuf()) && !e.target.closest('a')) { scriptClick(activeBuf(), +fr.dataset.y); return; }
    if (fr && isChannelList(activeBuf()) && !e.target.closest('a')) { channelListClick(activeBuf(), +fr.dataset.y); return; }
    const img = e.target.closest('.media img');
    if (img) window.open(img.dataset.full, '_blank', 'noopener');
  });
  // Message menu: right-click (unless on a link or selected text), long-press on touch.
  const msgRow = t => t.closest('#msgs .row[data-id]:not(.free)');
  box.addEventListener('contextmenu', e => {
    const row = msgRow(e.target);
    if (!row || e.target.closest('a') || String(window.getSelection() || '').trim()) return;
    e.preventDefault();
    if (Date.now() - (S.longPressAt || 0) < 800) return;
    openMessageMenu(row);
  });
  let mlp = null;
  const cancelMsgPress = () => { if (mlp) { clearTimeout(mlp.timer); mlp = null; } };
  box.addEventListener('pointerdown', e => {
    const row = msgRow(e.target);
    if (!row || e.pointerType === 'mouse' || e.target.closest('a, .nick, button')) return;
    cancelMsgPress();
    mlp = { x: e.clientX, y: e.clientY, timer: setTimeout(() => {
      mlp = null;
      S.longPressAt = Date.now();
      navigator.vibrate?.(10);
      window.getSelection()?.removeAllRanges();
      openMessageMenu(row);
    }, 500) };
  });
  box.addEventListener('pointermove', e => { if (mlp && Math.hypot(e.clientX - mlp.x, e.clientY - mlp.y) > 10) cancelMsgPress(); });
  for (const ev of ['pointerup', 'pointercancel', 'scroll']) box.addEventListener(ev, cancelMsgPress, { passive: true });
  $('#jump').addEventListener('click', scrollToBottom);
  // A double-click's two clicks already select and then edit an fset option;
  // just keep the browser from also selecting a word.
  box.addEventListener('dblclick', e => {
    if (e.target.closest('.row.free[data-y]') && activeBuf()?.lv.plugin === 'fset') window.getSelection()?.removeAllRanges();
  });
  $('#fsetBar').addEventListener('click', e => {
    const btn = e.target.closest('[data-cmd]');
    const b = activeBuf();
    if (btn && b) runBufferCommand(b, btn.dataset.cmd);
  });
  box.addEventListener('keydown', e => {
    const row = e.target.closest('.row.free[role=button]');
    if (!row || (!isScriptBuffer(activeBuf()) && !isChannelList(activeBuf())) || e.target.closest('a') || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (isChannelList(activeBuf())) channelListClick(activeBuf(), +row.dataset.y);
    else scriptClick(activeBuf(), +row.dataset.y);
  });
  $('#scriptBar').addEventListener('click', e => {
    const btn = e.target.closest('[data-script-action]');
    if (btn && !btn.disabled) scriptAction(btn.dataset.scriptAction);
  });
  $('#channelListBar').addEventListener('click', e => {
    const button = e.target.closest('[data-channel-action]');
    if (button && !button.disabled) channelListAction(button.dataset.channelAction);
  });
  $('#scriptConfirmApply').addEventListener('click', confirmScriptAction);
  $('#scriptConfirmCancel').addEventListener('click', () => $('#scriptConfirmDlg').close());
  $('#scriptConfirmDlg [data-close]').addEventListener('click', () => $('#scriptConfirmDlg').close());
  $('#scriptConfirmDlg').addEventListener('close', () => { scriptConfirmation = null; overlaysClosed(); });

  // Search
  const si = $('#searchInput');
  let searchTimer = 0;
  si.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 150); });
  si.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(searchTimer);
      if (!S.search || S.search.q !== si.value.trim().toLowerCase()) runSearch();
      else goToHit(S.search.idx + (e.shiftKey ? 1 : -1));
    } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSearch(); }
  });
  $('#btnSearch').addEventListener('click', () => ($('#searchBar').hidden ? openSearch() : closeSearch()));
  $('#searchPrev').addEventListener('click', () => S.search && goToHit(S.search.idx - 1));
  $('#searchNext').addEventListener('click', () => S.search && goToHit(S.search.idx + 1));
  $('#searchClose').addEventListener('click', () => closeSearch());
  $('#searchMore').addEventListener('click', searchOlder);
  $('#searchOnly').addEventListener('click', () => {
    if (!S.search) return;
    S.search.only = !S.search.only;
    rerenderKeepingPosition();
    if (S.search.idx >= 0) goToHit(S.search.idx); else updateSearchUI();
  });

  // Nicklist
  $('#nlBody').addEventListener('click', e => {
    const n = e.target.closest('[data-nick]');
    if (n) openNickMenu(n, n.dataset.nick);
  });

  // Composer
  const inp = $('#input');
  initComposerReview();
  document.addEventListener('pointerdown', prepareNotificationAudio, { passive: true });
  document.addEventListener('keydown', prepareNotificationAudio);
  inp.addEventListener('keydown', onInputKeydown);
  inp.addEventListener('input', () => {
    saveDraft(activeBuf(), inp.value);
    if (S.confirmPaste != null && inp.value !== S.confirmPaste) cancelPasteConfirm();
    autosize(); updateSendBtn();
    noteTyping();
    // A lone "/" offers the command palette.
    const lone = inp.value === '/' && S.confirmPaste == null;
    if (lone) setHint(`<button class="cmd-hint" type="button" data-palette>Browse commands… <kbd>${navigator.platform.startsWith('Mac') ? '⇧⌘P' : 'Ctrl Shift P'}</kbd></button>`);
    else if ($('#composerHint [data-palette]')) setHint('');
  });
  $('#composerHint').addEventListener('click', e => { if (e.target.closest('[data-palette]')) { setHint(''); openPalette(); } });
  $('#btnNextActivity')?.addEventListener('click', nextActive);
  $('#btnSend').addEventListener('click', () => { submitInput(); inp.focus(); });
  // Tapping these must not blur the input, or the phone keyboard closes.
  for (const id of ['#btnSend', '#btnTab']) $(id).addEventListener('pointerdown', e => { if (document.activeElement === inp) e.preventDefault(); });
  $('#btnTab').addEventListener('click', () => { if (inp.value.trim()) tabComplete(1); else inp.focus(); });

  // Uploads: button, paste, drag & drop
  $('#btnAttach').addEventListener('click', () => $('#fileInput').click());
  $('#fileInput').addEventListener('change', e => { queueUploads([...e.target.files]); e.target.value = ''; });
  $('#uploads').addEventListener('click', e => { const c = e.target.closest('[data-cancel-up]'); if (c) cancelUpload(+c.dataset.cancelUp); });
  inp.addEventListener('paste', e => {
    const files = [...(e.clipboardData?.files || [])];
    // Text pastes use the textarea's normal insertion and input event. Review
    // happens on Send; only the explicit upload choice may contact PrivateBin.
    if (!files.length) return;
    if (!uploadsEnabled()) return;
    e.preventDefault();
    queueUploads(files.map(renamePasted));
  });
  const main = $('.main');
  const draggingFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  let dragDepth = 0;
  main.addEventListener('dragenter', e => { if (!draggingFiles(e) || !uploadsEnabled()) return; e.preventDefault(); if (++dragDepth === 1) showDropZone(true); });
  main.addEventListener('dragover', e => { if (draggingFiles(e) && uploadsEnabled()) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  main.addEventListener('dragleave', e => { if (!draggingFiles(e) || !uploadsEnabled()) return; if (--dragDepth <= 0) { dragDepth = 0; showDropZone(false); } });
  main.addEventListener('drop', e => {
    if (!draggingFiles(e) || !uploadsEnabled()) return;
    e.preventDefault();
    dragDepth = 0;
    showDropZone(false);
    queueUploads([...e.dataTransfer.files]);
  });
  // A drop that misses the chat area must not navigate away from the app.
  window.addEventListener('dragover', e => { if (draggingFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', e => { if (draggingFiles(e)) e.preventDefault(); });

  // Switcher
  $('#swInput').addEventListener('input', renderSwitcher);
  $('#swInput').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) { e.preventDefault(); swSel = Math.min(swSel + 1, swItems.length - 1); paintSwitcher(); }
    else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) { e.preventDefault(); swSel = Math.max(swSel - 1, 0); paintSwitcher(); }
    else if (e.key === 'Enter') { e.preventDefault(); pickSwitcher(swSel); }
  });
  $('#swList').addEventListener('click', e => { const it = e.target.closest('[data-i]'); if (it) pickSwitcher(+it.dataset.i); });
  $('#switcherDlg').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  $('#switcherDlg').addEventListener('close', () => { overlaysClosed(); if (!matchMedia('(hover: none)').matches) inp.focus(); });
  // Command palette
  $('#palInput').addEventListener('input', renderPalette);
  $('#palInput').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) { e.preventDefault(); palSel = Math.min(palSel + 1, palItems.length - 1); paintPalette(); }
    else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) { e.preventDefault(); palSel = Math.max(palSel - 1, 0); paintPalette(); }
    else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); paletteHelp(palSel); }
    else if (e.key === 'Enter') { e.preventDefault(); pickPalette(palSel); }
  });
  $('#palList').addEventListener('click', e => { const it = e.target.closest('[data-i]'); if (it) pickPalette(+it.dataset.i); });
  $('#palHelp').addEventListener('click', () => paletteHelp(palSel));
  $('#paletteDlg').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  $('#paletteDlg').addEventListener('close', () => { overlaysClosed(); if (!matchMedia('(hover: none)').matches) inp.focus(); });
  $('#settingsDlg').addEventListener('close', overlaysClosed);
  window.addEventListener('popstate', () => {
    S.overlayPushed = false;
    if (anyOverlayOpen()) closeAllOverlays();
  });
  if (window.visualViewport) {
    visualViewport.addEventListener('resize', fitVisualViewport);
    visualViewport.addEventListener('scroll', fitVisualViewport);
    fitVisualViewport();
  }
  initSwipes();

  // Installable app
  updateAppManifest();
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); APP.prompt = e; renderInstallRow(); });
  window.addEventListener('appinstalled', () => { APP.prompt = null; renderInstallRow(); });
  $('#btnInstall').addEventListener('click', installApp);
  // Older cached HTML may not have update controls yet.
  $('#btnCheckUpdate')?.addEventListener('click', () => refreshApp({ checkOnly: true }));
  $('#btnRefreshApp')?.addEventListener('click', () => refreshApp());
  const appUpdates = $('#btnAppUpdates');
  if (appUpdates) {
    appUpdates.hidden = !/^https?:$/.test(location.protocol);
    appUpdates.addEventListener('click', () => openSettings('about'));
  }
  PHONE_MQ.addEventListener('change', () => {
    closeAllOverlays({ keepSettings: true });
    if ($('#settingsDlg').open) { renderSettingsNavigation(); overlayOpened(); }
    renderNicklist();
  });

  // Settings dialog
  initSettingsNavigation();
  const sd = $('#settingsDlg');
  sd.addEventListener('click', e => {
    // Backdrop click: the target is the <dialog> itself and the pointer is really
    // outside the panel (not a synthetic click forwarded from a label to its input).
    const box = $('.dlg', sd)?.getBoundingClientRect();
    const outside = !box || e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
    if ((e.target === sd && e.detail > 0 && outside) || e.target.closest?.('[data-close]')) {
      sd.close(); return;
    }
    const seg = e.target.closest('.seg button');
    if (seg) { setSetting(seg.parentElement.dataset.setting, seg.dataset.v); return; }
    const sw = e.target.closest('[data-accent]');
    if (sw) { setSetting('accent', sw.dataset.accent); return; }
    const tc = e.target.closest('[data-theme-pick]');
    if (tc) {
      // Show the pick straight away, unless the mode follows the system.
      if (settings.theme !== 'system') settings.theme = tc.dataset.mode;
      setSetting(tc.dataset.themePick, tc.dataset.palette);
    }
  });
  sd.addEventListener('change', e => {
    const el = e.target;
    if (!el.dataset.setting) return;
    if (el.type === 'range' || el.id === 'customCssText') return; // Range controls preview and save on input.
    if (el.type === 'checkbox') setSetting(el.dataset.setting, el.checked);
    else setSetting(el.dataset.setting, el.value.trim());
  });
  sd.addEventListener('input', e => {
    const el = e.target;
    if (el.type === 'range' && el.dataset.setting === 'fontSize') setSetting('fontSize', el.value);
    if (el.id === 'customCssText') {   // preview as you type, without re-rendering the chat
      settings.customCss = el.value.slice(0, CUSTOM_CSS_MAX);
      saveSettings(); applyCustomCss(); syncSettingsUI();
    }
  });
  $('#btnCssClear').addEventListener('click', () => { $('#customCssText').value = ''; settings.customCss = ''; saveSettings(); applyCustomCss(); syncSettingsUI(); });
  $('#btnUpTest').addEventListener('click', testUploadServer);

  // Global keys
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented) return;   // already handled (e.g. by the message box)
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !$('#chatScreen').hidden) { e.preventDefault(); openSwitcher(); return; }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'p' && !$('#chatScreen').hidden) { e.preventDefault(); openPalette(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f' && !$('#chatScreen').hidden && !document.querySelector('dialog[open]')) {
      e.preventDefault(); openSearch(); return;
    }
    if ($('#chatScreen').hidden || document.querySelector('dialog[open]')) return;
    const t0 = e.target;
    if (!(t0 instanceof HTMLInputElement || t0 instanceof HTMLSelectElement) && handleBufferKey(e)) return;
    if (e.key === 'Escape' && e.shiftKey) { e.preventDefault(); markAllRead(); return; }
    if (e.key === 'Escape') { closePopover(); closeDrawers(); if (!$('#searchBar').hidden) closeSearch(); return; }
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveBuffer(activeBuf(), e.key === 'ArrowUp' ? -1 : 1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); cycleBuffer(-1); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); cycleBuffer(1); return; }
      if (e.code === 'KeyA') { e.preventDefault(); nextActive(); return; }
      const dm = e.code.match(/^Digit(\d)$/);
      if (dm) {
        e.preventDefault();
        const n = dm[1] === '0' ? 10 : +dm[1];
        const b = [...S.buffers.values()].filter(x => x.number === n && !x.hidden).sort((x, y) => (x.lv.type === 'server') - (y.lv.type === 'server'))[0];
        if (b) activate(b.id);
        return;
      }
    }
    // Typing anywhere focuses the composer.
    const t = e.target;
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && !(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t.isContentEditable)) {
      inp.focus();
    }
  });
  document.addEventListener('pointerdown', e => { if (popEl && !popEl.contains(e.target)) closePopover(); }, true);
  // Phones fire resize when the address bar hides or the keyboard opens; only a
  // real width change (rotation, window resize) should close open menus.
  let lastWidth = innerWidth;
  window.addEventListener('resize', () => {
    if (innerWidth !== lastWidth) {
      lastWidth = innerWidth; closePopover(); scheduleNicklist();
      const anchor = captureScrollAnchor();
      if (fitMessageColumns()) restoreScrollAnchor(anchor);
    }
  });
  $('#msgs').addEventListener('scroll', closePopover, { passive: true });

  // Visibility: place an "unread" marker for lines that arrive while away.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkConnection();
    if (!document.hidden) { refreshFilterState(); syncHotlist(); }
    const b = activeBuf();
    if (!b) return;
    if (document.hidden) {
      if (S.pinned && !b.savedAnchor) S.awayMarker = !!advanceReadMarker(b);
      else S.awayMarker = false;
    } else {
      S.awayMarker = false;
      if ((S.pinned && !b.savedAnchor) || b.type === 'free') {
        markRead(b);
        closeNotifications(b);
        renderSidebar(); updateTitle();
        markReadSoon(b);
      }
    }
  });
  window.addEventListener('online', checkConnection);
  window.addEventListener('pageshow', e => { if (e.persisted) checkConnection(); });

  restoreLogin(saved);
}

// Fills in the remembered password (it may come from the host app's keychain,
// so this is async) and auto-connects.
async function restoreLogin(saved) {
  const password = await loadPassword(saved);
  if (password) $('#cPass').value = password;
  if (saved?.auto && saved.host && password) {
    setConnecting(true);
    connect({ ...saved, password, path: saved.path || '/api', auth: saved.auth || 'auto' });
    return;
  }
  showScreen('connect');
  (saved?.host ? $('#cPass') : $('#cHost')).focus();
  if (PUBLIC && !saved?.host) detectOwnRelay();
}

init();
