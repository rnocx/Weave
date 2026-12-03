/* ═══════════════════════════════════════════════════════════════════════════
   File uploads — four backends:
   • Litterbox (https://litterbox.catbox.moe), tmpfiles (https://tmpfiles.org)
     and Filebin (https://filebin.net): public, anonymous, temporary.
   • Jirafeau (https://gitlab.com/jirafeau/Jirafeau), self-hosted:
   Uses script.php's chunked API (init_async → push_async… → end_async), the
   same one Jirafeau's own page uses, so files bigger than PHP's per-request
   limit work. The server must send Access-Control-Allow-Origin on script.php,
   otherwise the browser won't let this page read the responses (see README).
   ═══════════════════════════════════════════════════════════════════════════ */
const UP = { queue: [], active: null, info: null, seq: 0 };
const MIN_CHUNK = 64 * 1024;

class UploadError extends Error {}

function uploadBase() {
  let u = (settings.uploadUrl || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  u = u.replace(/[?#].*$/, '').replace(/\/(?:index|script|f)\.php$/i, '');
  return u.replace(/\/*$/, '/');
}
const PUBLIC_HOSTS = { litterbox: 'Litterbox', tmpfiles: 'tmpfiles.org', filebin: 'Filebin' };
function uploadsEnabled() {
  return !!PUBLIC_HOSTS[settings.uploadBackend] || (settings.uploadBackend === 'jirafeau' && !!uploadBase());
}
function uploadHost() {
  if (PUBLIC_HOSTS[settings.uploadBackend]) return PUBLIC_HOSTS[settings.uploadBackend];
  if (settings.uploadBackend !== 'jirafeau') return '';
  try { return new URL(uploadBase()).host; } catch { return ''; }
}

function fmtSize(n) {
  if (n < 1024) return n + ' B';
  const units = ['KB', 'MB', 'GB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
  return (n < 10 ? n.toFixed(1) : Math.round(n)) + ' ' + units[i];
}
const safeFileName = name => String(name).replace(/[^\w.\-]+/g, '_').slice(-80) || 'file';

function corsError(url) {
  let host = url;
  try { host = new URL(url).host; } catch {}
  if (window.__weaveNetwork?.fetch) return new UploadError(`Can't reach the upload server at ${host}. Check the URL, connection and TLS certificate.`);
  const origin = location.origin === 'null' ? 'file://' : location.origin;
  return new UploadError(`Can't talk to the upload server at ${host}. Check the URL, and that the server allows this page (${origin}) with an Access-Control-Allow-Origin header on script.php — see the README.`);
}

// XHR rather than fetch: it reports upload progress. Note that listening for
// upload progress turns the request into a CORS "preflighted" one: servers
// that don't answer OPTIONS with a 2xx (Litterbox replies 405) then block it,
// so only pass onProgress for servers known to handle preflight.
function xhrPost(url, fields, opts) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v == null) continue;
    if (Array.isArray(v)) fd.append(k, v[0], v[1]); else fd.append(k, v);
  }
  return xhrSend(url, fd, opts);
}
function xhrSend(url, body, { onProgress, up } = {}) {
  if (window.__weaveNetwork?.upload) return window.__weaveNetwork.upload(url, body, { onProgress, up });
  return new Promise((resolve, reject) => {
    if (up?.cancelled) return reject(new DOMException('Upload cancelled', 'AbortError'));
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    if (onProgress) xhr.upload.onprogress = e => onProgress(e.loaded);
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
    xhr.onerror = () => reject(corsError(url));   // network failure and CORS block look the same
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    if (up) up.xhr = xhr;
    xhr.send(body);
  });
}

async function jirafeauInfo(base) {
  if (UP.info?.base === base) return UP.info;
  const get = q => networkFetch(`${base}script.php?${q}`, { cache: 'no-store' }).then(r => r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status)));
  let cap, max, ver;
  try { [cap, max, ver] = await Promise.all(['get_capacity', 'get_maximal_upload_size', 'get_version'].map(get)); }
  catch { throw corsError(base); }
  if (!/^\d+\.\d+/.test(ver.trim())) throw new UploadError(`${new URL(base).host} doesn't look like a Jirafeau server.`);
  UP.info = { base, capacity: parseInt(cap, 10) || 0, maxMB: parseFloat(max) || 0, version: ver.trim() };
  return UP.info;
}

const JIRAFEAU_ERRORS = [
  [/^Error (2|19)\b/, () => 'The upload server needs an upload password. Set it in Settings → File uploads.'],
  [/^Error (3|20)\b/, () => 'The upload server rejected the upload password.'],
  [/^Error (4|22)\b/, () => `The upload server doesn't allow keeping files for "${settings.uploadTime}". Pick another duration in Settings → File uploads.`],
  [/^Error 26\b/, () => 'One-time downloads are disabled on the upload server. Turn off "Delete after first download".'],
  [/^Error 1[34]\b/, () => 'The upload server requires a download password, which Weave doesn\'t support.'],
  [/above upload limit/i, () => 'The file is larger than the upload server allows.'],
];
function jirafeauCheck(text) {
  const t = text.trim();
  if (!/^Error/i.test(t)) return t;
  const hit = JIRAFEAU_ERRORS.find(([re]) => re.test(t));
  throw new UploadError(hit ? hit[1]() : 'Upload server: ' + t);
}

const JIRAFEAU_LIFETIMES = { minute: 60, hour: 3600, day: 86400, week: 604800,
  fortnight: 1209600, month: 2592000, quarter: 7776000, year: 31536000 };
async function jirafeauUpload(up) {
  const base = uploadBase();
  const lifetime = settings.uploadTime || 'day', oneTime = !!settings.uploadOneTime;
  const info = await jirafeauInfo(base);
  const f = up.file;
  if (info.maxMB > 0 && f.size > info.maxMB * 1048576) {
    throw new UploadError(`${f.name} is ${fmtSize(f.size)}; the upload server accepts up to ${info.maxMB} MB.`);
  }
  const api = action => `${base}script.php?${action}`;
  const started = Date.now(); // Jirafeau sets the deadline during init_async.
  const init = await xhrPost(api('init_async'), {
    filename: f.name,
    type: f.type || 'application/octet-stream',
    time: lifetime,
    upload_password: settings.uploadPassword || null,
    one_time_download: oneTime ? '1' : null,
  }, { up });
  let [ref, code] = jirafeauCheck(init.text).split('\n').map(s => s.trim());
  // Stay under PHP's per-request limit; multipart framing adds a little.
  let chunk = Math.max(MIN_CHUNK, Math.floor((info.capacity || 2 * 1048576) * 0.9));
  let off = 0;
  do {
    const blob = f.slice(off, off + chunk);
    const res = await xhrPost(api('push_async'), { ref, code, data: [blob, f.name] }, { up, onProgress: n => setUploadProgress(up, off + n) });
    // The real limit can be lower than advertised (post_max_size, a proxy):
    // PHP then drops the body ("Error 23") or flags it — retry with smaller chunks.
    const tooBig = res.status === 413 || /upload error|^Error 23\b/i.test(res.text.trim());
    if (tooBig && chunk > MIN_CHUNK) { chunk = Math.max(MIN_CHUNK, Math.floor(chunk / 2)); setUploadProgress(up, off); continue; }
    if (res.status >= 400) throw new UploadError(`Upload server returned HTTP ${res.status}.`);
    code = jirafeauCheck(res.text);
    off += blob.size;
    setUploadProgress(up, off);
  } while (off < f.size);
  const end = await xhrPost(api('end_async'), { ref, code }, { up });
  const [hash, del, key = ''] = jirafeauCheck(end.text).split('\n').map(s => s.trim());
  const h = 'h=' + encodeURIComponent(hash);
  const k = key ? '&k=' + key : '';   // the server already URL-encodes the key
  const viewable = (/^(image|video|audio)\//.test(f.type) && !/svg/i.test(f.type)) || f.type === 'text/plain';
  // For previewable files link Jirafeau's inline view, with the file name in
  // the fragment: readers see what it is, and chat clients spot media by extension.
  const url = `${base}f.php?${h}${k}` + (viewable ? `&p=1#${safeFileName(f.name)}` : '');
  return { service: 'jirafeau', name: f.name, size: f.size, url,
    deleteUrl: `${base}f.php?${h}&d=${encodeURIComponent(del)}`, at: Date.now(),
    expires: JIRAFEAU_LIFETIMES[lifetime] ? started + JIRAFEAU_LIFETIMES[lifetime] * 1000 : null,
    uploadTime: lifetime, oneTime };
}

// Litterbox: one multipart POST, the response body is the file URL (or an
// error message with a non-200 status). It sends Access-Control-Allow-Origin: *.
const LITTERBOX = {
  api: 'https://litterbox.catbox.moe/resources/internals/api.php',
  maxBytes: 1024 ** 3,
  hours: { '1h': 1, '12h': 12, '24h': 24, '72h': 72 },
};
async function litterboxUpload(up) {
  const f = up.file;
  if (f.size > LITTERBOX.maxBytes) throw new UploadError(`${f.name} is ${fmtSize(f.size)}; Litterbox accepts up to 1 GB.`);
  const time = LITTERBOX.hours[settings.litterboxTime] ? settings.litterboxTime : '24h';
  // No progress listener: Litterbox answers the CORS preflight that would
  // trigger with 405, and the browser then blocks the upload.
  up.indeterminate = true;
  renderUploads();
  let res;
  try {
    res = await xhrPost(LITTERBOX.api, { reqtype: 'fileupload', time, fileToUpload: [f, f.name] }, { up });
  } catch (e) {
    if (e instanceof UploadError) throw new UploadError('Couldn\'t reach Litterbox. Check your connection, and whether a content or ad blocker is blocking catbox.moe.');
    throw e;
  }
  const text = res.text.trim();
  if (res.status === 403) {
    throw new UploadError('Litterbox refused the upload (HTTP 403). Its firewall may be blocking your network for a while; try again later or use another service.');
  }
  if (res.status !== 200 || !/^https:\/\/\S+$/.test(text)) {
    throw new UploadError(`Litterbox: ${text && text.length < 200 && !text.startsWith('<') ? text : 'HTTP ' + res.status}`);
  }
  setUploadProgress(up, f.size);
  return { service: 'litterbox', name: f.name, size: f.size, url: text, deleteUrl: null, at: Date.now(), expires: Date.now() + LITTERBOX.hours[time] * 3600000 };
}

const parseJSON = text => { try { return JSON.parse(text); } catch { return null; } };
const shortReply = (text, status) => text && text.length < 200 && !/^\s*</.test(text) ? text.trim() : 'HTTP ' + status;
const unreachable = host => new UploadError(`Couldn't reach ${host}. Check your connection, and whether a content or ad blocker is blocking it.`);

// tmpfiles.org: multipart POST of "file" plus "expire" (seconds, up to 48 h),
// answered with JSON. It handles the CORS preflight, so progress works. The
// returned URL is the file's page: its direct link is signed and short-lived.
const TMPFILES = {
  api: 'https://tmpfiles.org/api/v1/upload',
  maxBytes: 100 * 1024 ** 2,
  hours: { '1h': 1, '6h': 6, '24h': 24, '48h': 48 },
};
async function tmpfilesUpload(up) {
  const f = up.file;
  if (f.size > TMPFILES.maxBytes) throw new UploadError(`${f.name} is ${fmtSize(f.size)}; tmpfiles.org accepts up to 100 MB.`);
  const hours = TMPFILES.hours[settings.tmpfilesTime] || 1;
  let res;
  try {
    res = await xhrPost(TMPFILES.api, { file: [f, f.name], expire: String(hours * 3600) }, { up, onProgress: n => setUploadProgress(up, n) });
  } catch (e) {
    if (e instanceof UploadError) throw unreachable('tmpfiles.org');
    throw e;
  }
  const j = parseJSON(res.text);
  const url = j?.status === 'success' && j.data?.url;
  if (res.status !== 200 || !/^https:\/\/tmpfiles\.org\/\S+$/.test(url || '')) {
    if (res.status === 413) throw new UploadError(`${f.name} is larger than tmpfiles.org allows.`);
    throw new UploadError(`tmpfiles.org: ${j?.message || j?.error || shortReply(res.text, res.status)}`);
  }
  setUploadProgress(up, f.size);
  return { service: 'tmpfiles', name: f.name, size: f.size, url, deleteUrl: null, at: Date.now(), expires: Date.now() + hours * 3600000 };
}

// Filebin: the raw file is POSTed to /<bin>/<name>; the bin is created on the
// fly. Every upload gets its own random bin, since anyone who knows a bin's
// address can see and delete everything in it. Its preflight answer allows no
// extra headers, so the body goes as an untyped Blob (no Content-Type) —
// Filebin detects the type itself. Deleting needs a DELETE request, which the
// preflight doesn't allow either, so Weave links to the bin's page for that.
const FILEBIN = { base: 'https://filebin.net/' };
function randomBinName() {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return 'weave' + [...crypto.getRandomValues(new Uint8Array(16))].map(b => abc[b % abc.length]).join('');
}
async function filebinUpload(up) {
  const f = up.file;
  const bin = randomBinName(), name = safeFileName(f.name);
  const url = `${FILEBIN.base}${bin}/${encodeURIComponent(name)}`;
  let res;
  try {
    res = await xhrSend(url, new Blob([f]), { up, onProgress: n => setUploadProgress(up, n) });
  } catch (e) {
    if (e instanceof UploadError) throw unreachable('Filebin');
    throw e;
  }
  if (res.status !== 201 && res.status !== 200) {
    const why = { 403: 'Filebin doesn\'t accept this file type or content.', 413: `${f.name} is larger than Filebin allows.`, 507: 'Filebin is out of space right now. Try again later.' }[res.status];
    throw new UploadError(why || `Filebin: ${shortReply(res.text, res.status)}`);
  }
  const j = parseJSON(res.text);
  const deadline = Date.parse(j?.bin?.expired_at);
  const expires = Number.isFinite(deadline) && deadline > 0 ? deadline : null;
  setUploadProgress(up, f.size);
  return { service: 'filebin', name: f.name, size: f.size, url, deleteUrl: null, manageUrl: FILEBIN.base + bin, at: Date.now(), expires };
}

const UPLOADERS = { litterbox: litterboxUpload, tmpfiles: tmpfilesUpload, filebin: filebinUpload, jirafeau: jirafeauUpload };

function queueUploads(files, buf = activeBuf()) {
  if (!files.length) return;
  if (!uploadsEnabled()) {
    toast('File uploads are off. Turn them on in Settings → File uploads.', { error: true });
    openSettings('uploads');
    return;
  }
  if (!buf) return;
  for (const file of files) UP.queue.push({ id: ++UP.seq, file, bufId: buf.id, bufName: buf.name, loaded: 0 });
  renderUploads();
  pumpUploads();
}

async function pumpUploads() {
  if (UP.active || !UP.queue.length) return;
  const up = UP.active = UP.queue.shift();
  renderUploads();
  try {
    const res = await (UPLOADERS[settings.uploadBackend] || jirafeauUpload)(up);
    saveRecentUpload(res);
    deliverUploadLink(up, res);
  } catch (e) {
    if (e.name !== 'AbortError') {
      toast(e instanceof UploadError ? e.message : `Upload of ${up.file.name} failed: ${e.message}`, { error: true, ms: 10000 });
    }
  } finally {
    UP.active = null;
    renderUploads();
    pumpUploads();
  }
}

function cancelUpload(id) {
  if (UP.active?.id === id) { UP.active.cancelled = true; UP.active.xhr?.abort(); }
  else UP.queue = UP.queue.filter(u => u.id !== id);
  renderUploads();
}

function deliverUploadLink(up, res) {
  const b = S.buffers.get(up.bufId) || [...S.buffers.values()].find(x => x.name === up.bufName);
  if (!b) { toast(`Uploaded ${res.name}: ${res.url}`, { ms: 15000 }); return; }
  if (settings.uploadAction === 'send' && S.connected) { sendInput(b, res.url); return; }
  if (b.id === S.active) insertIntoInput(res.url);
  else {
    saveDraft(b, (b.draft ? b.draft.replace(/\s*$/, ' ') : '') + res.url + ' ');
    toast(`Link to ${res.name} added to your draft in ${b.short_name || b.name}`);
  }
}

function insertIntoInput(text) {
  const inp = $('#input');
  const s = inp.selectionStart ?? inp.value.length, e = inp.selectionEnd ?? s;
  const before = inp.value.slice(0, s), after = inp.value.slice(e);
  const head = before + (before && !/\s$/.test(before) ? ' ' : '') + text + (/^\s/.test(after) ? '' : ' ');
  inp.value = head + after;
  inp.selectionStart = inp.selectionEnd = head.length;
  inp.focus();
  autosize(); updateSendBtn();
}

function renderUploads() {
  const list = [UP.active, ...UP.queue].filter(Boolean);
  const box = $('#uploads');
  box.hidden = !list.length;
  box.innerHTML = list.map(u => {
    const active = u === UP.active;
    const pct = u.file.size ? Math.round(u.loaded / u.file.size * 100) : 100;
    const b = S.buffers.get(u.bufId);
    const dest = b && b.id !== S.active ? ` → ${esc(b.short_name || b.name)}` : '';
    return `<div class="up" data-up="${u.id}">${ico('clip', 'i-sm')}` +
      `<span class="up-name" title="${esc(u.file.name)}">${esc(u.file.name)}</span>` +
      `<span class="up-meta">${fmtSize(u.file.size)}${dest}</span>` +
      `<span class="up-bar${active && u.indeterminate ? ' indet' : ''}"><i style="width:${active ? pct : 0}%"></i></span>` +
      `<span class="up-pct">${!active ? 'Queued' : u.indeterminate ? 'Uploading…' : pct + '%'}</span>` +
      `<button class="icon-btn up-x" type="button" data-cancel-up="${u.id}" title="Cancel">${ico('x', 'i-sm')}</button></div>`;
  }).join('');
}

function setUploadProgress(up, loaded) {
  up.loaded = Math.min(loaded, up.file.size);
  if (up.indeterminate) return;
  const row = $(`#uploads [data-up="${up.id}"]`);
  if (!row) return;
  const pct = up.file.size ? Math.round(up.loaded / up.file.size * 100) : 100;
  $('.up-bar i', row).style.width = pct + '%';
  $('.up-pct', row).textContent = pct + '%';
}

// Clipboard images arrive as "image.png"; give them a unique, dated name.
function renamePasted(f) {
  if (!/^image\.\w+$/i.test(f.name) && f.name) return f;
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const ext = (f.type.split('/')[1] || 'bin').replace(/[^\w]/g, '');
  return new File([f], `pasted-${stamp}.${ext}`, { type: f.type });
}

async function testUploadServer() {
  if (settings.uploadBackend !== 'jirafeau') return;
  const s = $('#upStatus');
  const base = uploadBase();
  if (!base) { s.innerHTML = '<span class="muted">Uploads are off — no server set.</span>'; return; }
  s.innerHTML = '<span class="muted">Checking…</span>';
  UP.info = null;
  try {
    const i = await jirafeauInfo(base);
    s.innerHTML = `<span class="ok-txt">Jirafeau ${esc(i.version)}</span> <span class="muted">· up to ${i.maxMB ? i.maxMB + ' MB' : 'any size'} per file</span>`;
  } catch (e) { s.innerHTML = `<span class="err-txt">${esc(e.message)}</span>`; }
}

// Recent uploads are local records. Never probe download or deletion URLs:
// a download can consume a one-time file, and hosts may block cross-origin checks.
let recentUploadsTimer = 0, recentUndo = null, recentUndoTimer = 0;
function uploadExpiry(upload) {
  return typeof upload.expires === 'number' && Number.isFinite(upload.expires) && upload.expires > 0 ? upload.expires : null;
}
function readRecentUploads() {
  const saved = store.get('uploads', []), now = Date.now(), seen = new Set();
  let changed = !Array.isArray(saved);
  const list = [];
  for (const upload of Array.isArray(saved) ? saved : []) {
    if (!upload || typeof upload !== 'object' || typeof upload.url !== 'string' || typeof upload.name !== 'string' ||
        (uploadExpiry(upload) !== null && uploadExpiry(upload) <= now)) { changed = true; continue; }
    let record = upload;
    if (typeof upload.id !== 'string' || !upload.id || seen.has(upload.id)) {
      record = { ...upload, id: 'upload-' + Date.now().toString(36) + '-' + (++UP.seq) + '-' + Math.random().toString(36).slice(2) };
      changed = true;
    }
    seen.add(record.id);
    list.push(record);
  }
  if (changed) store.set('uploads', list);
  return list;
}
function saveRecentUpload(upload) {
  const list = readRecentUploads();
  if (uploadExpiry(upload) === null || uploadExpiry(upload) > Date.now()) list.unshift(upload);
  store.set('uploads', list.slice(0, 20));
  readRecentUploads(); // Assign a stable ID and discard already-expired uploads.
  if ($('#settingsDlg').open) renderRecentUploads();
}
function removeRecentUpload(id) {
  const list = readRecentUploads(), index = list.findIndex(upload => upload.id === id);
  if (index < 0) { renderRecentUploads(); return; }
  const [upload] = list.splice(index, 1);
  store.set('uploads', list);
  recentUndo = { upload, index, until: Date.now() + 8000 };
  clearTimeout(recentUndoTimer);
  recentUndoTimer = setTimeout(() => { recentUndo = null; renderRecentUploadNotice(); }, 8000);
  renderRecentUploads();
  const buttons = $$('[data-remove-upload]', $('#recentUploads'));
  (buttons[Math.min(index, buttons.length - 1)] || $('#recentUploads')).focus({ preventScroll: true });
}
function undoRecentUpload() {
  const undo = recentUndo;
  recentUndo = null; clearTimeout(recentUndoTimer);
  if (undo && undo.until > Date.now() && (uploadExpiry(undo.upload) === null || uploadExpiry(undo.upload) > Date.now())) {
    const list = readRecentUploads();
    if (!list.some(upload => upload.id === undo.upload.id)) {
      list.splice(Math.min(undo.index, list.length), 0, undo.upload);
      store.set('uploads', list.slice(0, 20));
    }
  }
  renderRecentUploads();
  const restored = undo && $$('[data-remove-upload]').find(button => button.dataset.removeUpload === undo.upload.id);
  (restored || $('#recentUploads')).focus({ preventScroll: true });
}
function renderRecentUploadNotice() {
  if (recentUndo && recentUndo.until <= Date.now()) recentUndo = null;
  $('#recentUploadNotice').hidden = !recentUndo;
  $('#recentUploadNoticeText').textContent = recentUndo ? `Removed ${recentUndo.upload.name} from this list.` : '';
}
function renderRecentUploads() {
  const all = readRecentUploads(), list = all.slice(0, 10);
  const hints = ['Expired uploads are removed automatically. Removing an entry here keeps the hosted file.'];
  if (list.some(u => u.deleteUrl)) hints.push('"Delete…" opens Jirafeau’s delete page.');
  if (list.some(u => u.manageUrl)) hints.push('"Manage…" opens the Filebin bin.');
  $('#recentHint').textContent = hints.join(' ');
  $('#recentHint').hidden = false;
  $('#recentUploads').innerHTML = list.length ? list.map(u => {
    const link = (cls, href, label) => `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    const expiry = uploadExpiry(u);
    const lifetime = expiry !== null ? expiryText(expiry) : u.uploadTime === 'none' ? 'No scheduled expiry' : 'Expiry unknown';
    const tail = u.deleteUrl ? link('ru-del', u.deleteUrl, 'Delete…') : u.manageUrl ? link('ru-man', u.manageUrl, 'Manage…') : '';
    return `<div class="ru"><a class="ru-name" href="${esc(u.url)}" target="_blank" rel="noopener noreferrer" title="${esc(u.name)}">${esc(u.name)}</a>` +
      `<button class="ru-remove" type="button" data-remove-upload="${esc(u.id)}" aria-label="Remove ${esc(u.name)} from list">Remove from list</button>` +
      `<span class="ru-meta">${fmtSize(u.size)} · <span>${esc(lifetime)}</span>${u.oneTime ? ' · One-time download' : ''}</span>` +
      `<span class="ru-actions">${tail}</span></div>`;
  }).join('') : '<span class="muted">None yet.</span>';
  renderRecentUploadNotice();
  clearTimeout(recentUploadsTimer);
  if ($('#settingsDlg').open && !document.hidden) {
    const deadlines = all.map(uploadExpiry).filter(time => time !== null);
    if (deadlines.length) recentUploadsTimer = setTimeout(renderRecentUploads, Math.max(1, Math.min(60000, Math.min(...deadlines) - Date.now())));
  }
}
function initRecentUploads() {
  readRecentUploads();
  $('#recentUploads').addEventListener('click', event => {
    const button = event.target.closest('[data-remove-upload]');
    if (button) removeRecentUpload(button.dataset.removeUpload);
  });
  $('#recentUploadUndo').addEventListener('click', undoRecentUpload);
  $('#settingsDlg').addEventListener('close', () => { if (!$('#settingsDlg').open) clearTimeout(recentUploadsTimer); });
  document.addEventListener('visibilitychange', () => {
    clearTimeout(recentUploadsTimer);
    if (!document.hidden) {
      if ($('#settingsDlg').open) renderRecentUploads(); else readRecentUploads();
    }
  });
  window.addEventListener('storage', event => {
    if (event.key === 'weave.uploads' || event.key === null) {
      if ($('#settingsDlg').open) renderRecentUploads(); else readRecentUploads();
    }
  });
}
function expiryText(ts) {
  const remaining = ts - Date.now();
  if (remaining <= 0) return 'Expired';
  if (remaining < 60000) return 'Expires in under a minute';
  const mins = Math.ceil(remaining / 60000);
  if (mins < 60) return `Expires in ${mins} min`;
  const h = Math.ceil(mins / 60);
  return h < 48 ? `Expires in ${h} h` : `Expires in ${Math.ceil(h / 24)} days`;
}

function showDropZone(on) {
  $('#dropHost').textContent = on ? 'to ' + uploadHost() : '';
  $('#dropZone').hidden = !on;
}
