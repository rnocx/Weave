/* ═══════════════════════════════════════════════════════════════════════════
   Composer
   ═══════════════════════════════════════════════════════════════════════════ */
function autosize() {
  const t = $('#input');
  t.style.height = 'auto';
  t.style.height = Math.min(t.scrollHeight, innerHeight * 0.4) + 'px';
}
function updateSendBtn() { $('#btnSend').disabled = !$('#input').value.trim() || !S.connected; }

// PrivateBin v2: encryption keys stay in the link fragment.
let pasteUploading = false;
async function uploadLongPaste() {
  const inp = $('#input'), text = inp.value, b = activeBuf();
  if (pasteUploading || !b) return;
  pasteUploading = true;
  try {
    const host = new URL(settings.privatebinUrl.trim());
    if (!['https:', 'http:'].includes(host.protocol) || host.username || host.password || host.search || host.hash) {
      throw new Error('Set a valid PrivateBin HTTP(S) URL without credentials, query or fragment in Settings.');
    }
    toast('Uploading encrypted paste to ' + host.host + '…');
    const bytes = n => crypto.getRandomValues(new Uint8Array(n));
    const base64 = a => btoa(String.fromCharCode(...new Uint8Array(a)));
    const secret = bytes(32), iv = bytes(16), salt = bytes(8);
    const spec = [base64(iv), base64(salt), 100000, 256, 128, 'aes', 'gcm', 'none'];
    const adata = [spec, 'plaintext', 0, 0], enc = new TextEncoder();
    const material = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, material,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(JSON.stringify(adata)), tagLength: 128 },
      key, enc.encode(JSON.stringify({ paste: text })));
    let response;
    try {
      response = await fetch(host.href, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'JSONHttpRequest' },
      body: JSON.stringify({ v: 2, adata, ct: base64(encrypted), meta: { expire: '1week' } }), signal: AbortSignal.timeout(30000) });
    } catch (error) {
      if (error.name === 'TimeoutError') throw new Error('The PrivateBin host took too long to respond.');
      throw new Error('Could not reach the PrivateBin host from this page. It may block cross-origin uploads (CORS), even when its own website works. Check the browser console for details.');
    }
    if (!response.ok) throw new Error('Host returned ' + response.status);
    const result = await response.json();
    if (result.status !== 0 || !/^[a-f0-9]{16}$/i.test(result.id)) throw new Error(result.message || 'Invalid host response');
    const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let number = BigInt('0x' + [...secret].map(v => v.toString(16).padStart(2, '0')).join('')), fragment = '';
    while (number) { fragment = alphabet[Number(number % 58n)] + fragment; number /= 58n; }
    for (const byte of secret) { if (byte) break; fragment = '1' + fragment; }
    const url = host.href + '?' + result.id + '#' + fragment;
    if (activeBuf() === b && inp.value === text) {
      inp.value = url;
      saveDraft(b, url);
      autosize(); updateSendBtn();
    } else {
      toast('Paste uploaded: ' + url, { ms: 30000 });
    }
  } catch (error) {
    toast('Paste upload failed; text kept in your draft. ' + error.message, { error: true, ms: 10000 });
  } finally { pasteUploading = false; }
}

// Compare only HTTP(S) links, preserving fragments and meaningful query values.
// No URL is fetched, and no history is requested for this check.
function messageLinks(text) {
  return (text.match(/https?:\/\/[^\s<>]+/gi) || []).map(trimUrl);
}
function duplicateLinkKey(raw) {
  try {
    const u = new URL(raw);
    for (const name of [...u.searchParams.keys()]) {
      if (/^utm_/i.test(name) || /^(fbclid|gclid)$/i.test(name)) u.searchParams.delete(name);
    }
    u.searchParams.sort();
    return u.href;
  } catch { return raw; }
}
function repeatedLinks(b, text) {
  const wanted = new Set(messageLinks(text).map(duplicateLinkKey)), found = new Set();
  if (!wanted.size) return [];
  for (const line of b.lines) for (const url of messageLinks(stripAnsi(line.message || ''))) {
    if (wanted.has(duplicateLinkKey(url))) found.add(url);
    if (found.size >= 5) return [...found];
  }
  return [...found];
}
let composerReview = null;
function initComposerReview() {
  const d = $('#composerReviewDlg');
  d.addEventListener('close', () => {
    if (d.open) return;
    composerReview = null; overlaysClosed();
    if (!TOUCH_MQ.matches) $('#input').focus();
  });
  d.addEventListener('click', e => {
    const action = e.target.closest('[data-review]')?.dataset.review;
    if (!action) return;
    const review = composerReview;
    d.close(); composerReview = null;
    if (!review || action === 'cancel') return;
    // A review authorizes this draft, this connection and this buffer only.
    if (!S.connected || S.ws !== review.ws || activeBuf() !== review.buffer || $('#input').value !== review.text) {
      toast('The draft or connection changed. Review the message again.'); return;
    }
    if (action === 'upload') { uploadLongPaste(); return; }
    submitInput({ duplicatesReviewed: true, pasteReviewed: true, join: action === 'join', separate: action === 'separate' });
  });
}
function reviewComposer(b, text, duplicates, multiline) {
  const d = $('#composerReviewDlg');
  composerReview = { buffer: b, text, ws: S.ws };
  $('#composerReviewTitle').textContent = duplicates.length ? 'Link already shared' : 'Send multiple lines?';
  $('#composerReviewNote').textContent = (duplicates.length ? 'These links appear in this buffer’s loaded history. ' : '') +
    (multiline ? `Choose how to send ${text.split(/\r\n|\r|\n/).length} lines to ${b.short_name || b.name}.` : 'Send this message anyway?');
  $('#composerReviewPreview').textContent = (duplicates.length ? duplicates.join('\n') + '\n\n' : '') + text.slice(0, 6000);
  $('[data-review="join"]').hidden = !multiline;
  $('[data-review="upload"]').hidden = !multiline;
  $('[data-review="separate"]').hidden = !multiline || !b.input_multiline;
  $('[data-review="send"]').textContent = multiline ? (b.input_multiline ? 'Send multiline message' : 'Send separate lines') : 'Send anyway';
  if (!d.open) { d.showModal(); overlayOpened(); }
  $('[data-review="cancel"]', d).focus();
}
function submitInput({ duplicatesReviewed = false, pasteReviewed = false, join = false, separate = false } = {}) {
  const b = activeBuf();
  const inp = $('#input');
  const text = inp.value;
  if (!b || !text.trim()) return;
  if (!S.connected) { toast('Not connected', { error: true }); return; }
  const duplicates = settings.warnDuplicateLinks && !duplicatesReviewed && !text.trimStart().startsWith('/') ? repeatedLinks(b, text) : [];
  const multiline = text.split(/\r\n|\r|\n/).length > 1;
  if (duplicates.length || (multiline && !pasteReviewed)) { reviewComposer(b, text, duplicates, multiline); return; }
  const lines = b.input_multiline && !join && !separate ? [text] : join ? [text.split(/\r\n|\r|\n/).map(l => l.trim()).filter(Boolean).join(' ')] : text.split(/\r\n|\r|\n/).filter(l => l.trim());
  if (S.history[0] !== text) S.history.unshift(text);
  S.history.length = Math.min(S.history.length, 200);
  saveHistory();
  S.histPos = -1;
  S.confirmPaste = null;
  stopTyping('sent');
  for (const line of lines) sendInput(b, line);
  noteSwitchIntent(b, text.trim());
  inp.value = '';
  saveDraft(b, '');
  S.comp = null;
  setHint('');
  autosize(); updateSendBtn();
  scrollToBottom();
}

const PASTE_CONFIRM_LINES = 3;
function saveHistory() {
  if (settings.saveHistory) store.set('history', S.history.filter(h => !isSecret(h)).slice(0, 100));
  else store.del('history');
}
function cancelPasteConfirm() {
  if (S.confirmPaste == null) return false;
  S.confirmPaste = null;
  setHint('');
  return true;
}

/* ─── Typing notifications ─────────────────────────────────────────────── */
function renderTyping() {
  const el = $('#typingBar');
  const b = activeBuf();
  const names = settings.typing && b?.typers ? [...b.typers.keys()] : [];
  let text = '';
  if (names.length === 1) text = `${names[0]} is typing…`;
  else if (names.length === 2) text = `${names[0]} and ${names[1]} are typing…`;
  else if (names.length > 2) text = 'Several people are typing…';
  el.textContent = text;
  el.hidden = !text;
}
const TYPING_REFRESH = 5000, TYPING_PAUSE = 4000;
const typingOut = { id: null, state: 'done', at: 0, timer: null };
function sendTyping(b, state) {
  if (!b || !S.connected || !settings.typing || S.noTyping) return;
  typingOut.state = state; typingOut.at = Date.now(); typingOut.id = state === 'done' || state === 'sent' ? null : b.id;
  request('POST', '/api/typing', { buffer_id: +b.id, state }).catch(e => { if (e.msg?.code === 404) S.noTyping = true; });   // relay without typing support: stop trying
}
function noteTyping() {
  const b = activeBuf();
  const v = $('#input').value;
  clearTimeout(typingOut.timer);
  // Slash commands and empty boxes are not "typing".
  if (!b || !v.trim() || v.startsWith('/')) { if (typingOut.id) sendTyping(S.buffers.get(typingOut.id), 'done'); return; }
  if (typingOut.id !== b.id || typingOut.state !== 'active' || Date.now() - typingOut.at > TYPING_REFRESH) sendTyping(b, 'active');
  typingOut.timer = setTimeout(() => { if (typingOut.id === b.id) sendTyping(b, 'paused'); }, TYPING_PAUSE);
}
function stopTyping(state = 'done') {
  clearTimeout(typingOut.timer);
  if (typingOut.id) sendTyping(S.buffers.get(typingOut.id), state);
}

function setHint(html) { $('#composerHint').innerHTML = html; }

async function tabComplete(dir) {
  const b = activeBuf();
  const inp = $('#input');
  if (!b || !S.connected) return;
  const c = S.comp;
  if (c && inp.value === c.applied) {
    c.i = (c.i + dir + c.list.length) % c.list.length;
    applyCompletion();
    return;
  }
  const text = inp.value, pos = inp.selectionStart;
  if (!text.slice(0, pos).trim()) return;
  let r;
  try { r = await request('POST', '/api/completion', { buffer_name: b.name, command: text, position: pos }); }
  catch { return; }
  const body = r.body;
  if (!body || !body.list?.length || inp.value !== text) return;
  S.comp = {
    list: body.list, i: dir > 0 ? 0 : body.list.length - 1,
    before: text.slice(0, body.position_replace), after: text.slice(pos),
    addSpace: body.add_space,
  };
  applyCompletion();
}
function applyCompletion() {
  const c = S.comp, inp = $('#input');
  const w = c.list[c.i];
  const head = c.before + w + (c.addSpace && !c.after.startsWith(' ') ? ' ' : '');
  inp.value = head + c.after;
  inp.selectionStart = inp.selectionEnd = head.length;
  c.applied = inp.value;
  autosize(); updateSendBtn();
  if (c.list.length > 1) {
    const start = clamp(c.i - 4, 0, Math.max(0, c.list.length - 9));
    const shown = c.list.slice(start, start + 9).map((x, k) => `<span class="${start + k === c.i ? 'on' : ''}">${esc(x)}</span>`).join('');
    setHint(`<div class="comp-list">${shown}${c.list.length > 9 ? `<span>+${c.list.length - 9}</span>` : ''}</div>`);
  } else setHint('');
}

function onInputKeydown(e) {
  const inp = e.target;
  if (handleBufferKey(e)) return;
  if (settings.terminalKeys && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && !e.isComposing) {
    const key = e.key.toLowerCase(), a = inp.selectionStart, z = inp.selectionEnd;
    const start = (a ? inp.value.lastIndexOf('\n', a - 1) + 1 : 0);
    const next = inp.value.indexOf('\n', z), end = next < 0 ? inp.value.length : next;
    if (key === 'a' || key === 'e') {
      e.preventDefault(); inp.setSelectionRange(key === 'a' ? start : end, key === 'a' ? start : end); return;
    }
    if (['u', 'k', 'w'].includes(key)) {
      e.preventDefault();
      const from = key === 'u' ? start : key === 'w' ? a - (inp.value.slice(start, a).match(/\S+\s*$|\s+$/)?.[0].length || 0) : a;
      inp.setRangeText('', from, key === 'k' ? end : z, 'end');
      inp.dispatchEvent(new Event('input', { bubbles: true })); return;
    }
  }
  if (e.key === 'Escape' && cancelPasteConfirm()) { e.preventDefault(); return; }
  if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
    if (inp.value.trim()) { e.preventDefault(); tabComplete(e.shiftKey ? -1 : 1); }
    return;
  }
  if (e.key !== 'Shift') { if (S.comp) { S.comp = null; setHint(''); } }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submitInput(); return; }
  if (e.key === 'ArrowUp' && !e.altKey && !e.shiftKey && !inp.value.slice(0, inp.selectionStart).includes('\n')) {
    if (!S.history.length) return;
    e.preventDefault();
    if (S.histPos === -1) S.histDraft = inp.value;
    S.histPos = Math.min(S.histPos + 1, S.history.length - 1);
    inp.value = S.history[S.histPos];
    inp.selectionStart = inp.selectionEnd = inp.value.length;
    autosize(); updateSendBtn();
    return;
  }
  if (e.key === 'ArrowDown' && !e.altKey && !e.shiftKey && S.histPos >= 0 && !inp.value.slice(inp.selectionEnd).includes('\n')) {
    e.preventDefault();
    S.histPos--;
    inp.value = S.histPos < 0 ? S.histDraft : S.history[S.histPos];
    inp.selectionStart = inp.selectionEnd = inp.value.length;
    autosize(); updateSendBtn();
    return;
  }
  if (e.key === 'PageUp' || e.key === 'PageDown') {
    e.preventDefault();
    const box = $('#msgs');
    box.scrollBy({ top: (e.key === 'PageUp' ? -1 : 1) * box.clientHeight * 0.85 });
  }
}

// Lays out every row first. With size estimates the bottom shifts a frame later
// and the reader is left short of it.
function snapToBottom(box) {
  box.classList.add('measuring');
  box.scrollTop = box.scrollHeight;
  box.classList.remove('measuring');
}

function scrollToBottom() {
  snapToBottom($('#msgs'));
  S.pinned = true; S.newCount = 0;
  updateJump();
}
