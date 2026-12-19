/* ─── OTR for private IRC chats ───────────────────────────────────────── */
// WeeChat's otr plugin does the cryptography and keeps the keys. Weave only
// reads the otr_* local variables it sets on private buffers and sends /otr
// commands. Nothing secret is stored in the browser.
const OTR_LEVELS = {
  unknown: { icon: 'help', label: 'OTR status unknown' },
  plain: { icon: 'lockOpen', label: 'Not encrypted' },
  encrypted: { icon: 'lock', label: 'Encrypted · not verified' },
  verified: { icon: 'lockCheck', label: 'Encrypted · verified' },
};

function otrLevel(b) {
  if (b?.lv.plugin !== 'irc' || b.lv.type !== 'private') return null;
  // The plugin only keeps these variables up to date while its `otr` item is on
  // a bar. Without them, do not claim either way.
  if (!Object.hasOwn(b.lv, 'otr_encrypted')) return 'unknown';
  const on = value => value === 'true' || value === '1';
  if (!on(b.lv.otr_encrypted)) return 'plain';
  return on(b.lv.otr_authenticated) ? 'verified' : 'encrypted';
}

function otrBadgeHtml(b) {
  const level = otrLevel(b);
  if (level !== 'encrypted' && level !== 'verified') return '';
  return `<span class="b-otr ${level}" title="${OTR_LEVELS[level].label}">${ico(OTR_LEVELS[level].icon)}</span>`;
}

// Stable WeeChat has no otr plugin yet. Ask the relay for its command list once
// per connection so the "unknown" state only appears where /otr exists. A chat
// that already reports otr_* variables proves the plugin is there.
function probeOtrPlugin(b) {
  if (S.otrPlugin != null || S.otrProbing || !S.connected) return;
  S.otrProbing = true;
  const ws = S.ws;
  request('POST', '/api/completion', { buffer_name: b.name, command: '/', position: 1 })
    .then(r => { if (ws === S.ws) S.otrPlugin = (r.body?.list || []).some(c => c.replace(/^\//, '') === 'otr'); })
    .catch(() => { if (ws === S.ws) S.otrPlugin = false; })
    .finally(() => { if (ws === S.ws) { S.otrProbing = false; renderOtrControl(); } });
}

function renderOtrControl() {
  const btn = $('#btnOtr'), b = activeBuf(), level = otrLevel(b);
  if (level === 'unknown' && S.otrPlugin == null) probeOtrPlugin(b);
  btn.hidden = !level || (level === 'unknown' && S.otrPlugin !== true);
  if (btn.hidden) return;
  const { icon, label } = OTR_LEVELS[level];
  btn.className = `pill-btn otr-btn ${level}`;
  btn.innerHTML = ico(icon, 'i-sm') + `<span class="otr-label">${label}</span>`;
  btn.title = `${label}. Click for OTR options`;
  btn.setAttribute('aria-label', `OTR: ${label}. Open options`);
}

function openOtrMenu(anchor) {
  const b = activeBuf(), level = otrLevel(b);
  if (!level) return;
  const peer = b.short_name || b.name;
  const notes = {
    unknown: 'WeeChat is not reporting the OTR state of this chat.',
    plain: `Start an OTR session so only you and ${esc(peer)} can read this chat.`,
    encrypted: `Messages are encrypted, but you haven't confirmed who ${esc(peer)} is.`,
    verified: `You confirmed ${esc(peer)}'s fingerprint. WeeChat warns you if it changes.`,
  };
  const item = (act, icon, text, cmd, cls = '') =>
    `<button class="pop-i ${cls}" data-act="${act}" role="menuitem" ${S.connected ? '' : 'disabled'}>${ico(icon)}${text}<code class="pop-cmd">${cmd}</code></button>`;
  let html = `<div class="pop-h"><span class="b-ico otr-ico ${level}">${ico(OTR_LEVELS[level].icon)}</span><div style="min-width:0"><b>${OTR_LEVELS[level].label}</b><small>${notes[level]}</small></div></div>`;
  if (level === 'unknown') {
    html += `<div class="pop-lbl otr-fix">Add <code>[otr]</code> to <code>weechat.bar.status.items</code> (see <code>/help otr</code>), then reopen this chat. Until then Weave cannot tell whether it is encrypted.</div>`;
    html += item('status', 'info', 'Check status in chat', '/otr status');
    html += item('start', 'lock', 'Start OTR session', '/otr start');
    html += item('finish', 'x', 'End session', '/otr finish', 'danger');
  } else if (level === 'plain') {
    html += item('start', 'lock', 'Start OTR session', '/otr start');
  } else {
    if (level === 'encrypted') {
      html += item('ask', 'help', 'Verify with a question…', '/otr smp ask');
      html += item('respond', 'msg', 'Answer a request…', '/otr smp respond');
      html += item('abort', 'x', 'Cancel verification', '/otr smp abort');
      html += item('trust', 'check', 'Trust this fingerprint', '/otr trust');
    } else {
      html += item('distrust', 'x', 'Remove trust', '/otr distrust');
    }
    html += item('status', 'info', 'Show details in chat', '/otr status');
    html += `<div class="pop-sep"></div>` + item('finish', 'x', 'End session', '/otr finish', 'danger');
  }
  const p = openPopover(anchor, html);
  p.addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    // Trusting skips the fingerprint comparison, so ask for a second click.
    if (act === 'trust' && !btn.classList.contains('confirm')) {
      btn.classList.add('confirm');
      btn.firstElementChild.nextSibling.textContent = 'Click again: I compared the fingerprints';
      return;
    }
    closePopover();
    if (act === 'ask' || act === 'respond') { openOtrDialog(b, act); return; }
    const commands = {
      start: '/otr start', finish: '/otr finish', status: '/otr status',
      trust: '/otr trust', distrust: '/otr distrust', abort: '/otr smp abort',
    };
    if (commands[act]) sendInput(b, commands[act]);
    $('#btnOtr').focus({ preventScroll: true });
  });
  $('button', p)?.focus({ preventScroll: true });
}

function openOtrDialog(b, mode) {
  const d = $('#otrDlg'), peer = b.short_name || b.name;
  d.dataset.buffer = b.id; d.dataset.mode = mode;
  const ask = mode === 'ask';
  $('#otrTitle').textContent = ask ? `Verify ${peer}` : `Answer ${peer}`;
  $('#otrNote').textContent = ask
    ? `Ask a question only ${peer} can answer, or agree on a secret first. If ${peer} enters the same secret, the fingerprint is marked as verified.`
    : `${peer} asked you to verify. Enter the secret you agreed on, or the answer to their question (it is shown in the chat).`;
  $('#otrQuestionField').hidden = !ask;
  $('#otrQuestion').value = ''; $('#otrSecret').value = '';
  $('#otrSubmit').textContent = ask ? 'Send request' : 'Send answer';
  $('#otrWire').textContent = 'WeeChat receives this as a command through your relay connection. Do not use a password.';
  $('#otrError').hidden = true;
  d.showModal(); overlayOpened();
  (ask ? $('#otrQuestion') : $('#otrSecret')).focus();
}

function otrVerifyCommand(mode, question, secret) {
  const bad = /["\r\n\0]/;
  if (!secret) throw new Error('Enter the shared secret.');
  if (bad.test(secret) || bad.test(question)) throw new Error('Quotes and line breaks are not allowed.');
  if (mode === 'respond') return `/otr smp respond "${secret}"`;
  return question ? `/otr smp ask "${question}" "${secret}"` : `/otr smp ask "${secret}"`;
}

function initOtr() {
  $('#btnOtr').addEventListener('click', e => openOtrMenu(e.currentTarget));
  $('#otrDlg [data-close]').addEventListener('click', () => $('#otrDlg').close());
  $('#otrDlg').addEventListener('close', () => { $('#otrSecret').value = ''; overlaysClosed(); });
  $('#otrForm').addEventListener('submit', async e => {
    e.preventDefault();
    const d = $('#otrDlg'), b = S.buffers.get(d.dataset.buffer), err = $('#otrError');
    err.hidden = true;
    try {
      if (!b || !S.connected) throw new Error('This chat is no longer available.');
      const mode = d.dataset.mode;
      const cmd = otrVerifyCommand(mode, $('#otrQuestion').value.trim(), $('#otrSecret').value.trim());
      await sendInput(b, cmd);
      d.close();
      toast(mode === 'ask' ? 'Verification request sent' : 'Answer sent');
    } catch (failure) { err.textContent = failure.message; err.hidden = false; }
  });
}
