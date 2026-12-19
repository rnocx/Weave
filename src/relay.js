/* ═══════════════════════════════════════════════════════════════════════════
   Connection & protocol
   ═══════════════════════════════════════════════════════════════════════════ */
// JSON.parse would round integers above 2^53 — quote long numeric ids first.
const BIG_ID_RE = /"([A-Za-z_]*id)":(-?\d{16,})(?:\.0+)?(?=[,}\]])/g;

const connectionTrace = { started: Date.now(), stages: [] };
function connectionStage(stage) {
  connectionTrace.stages.push(`${((Date.now() - connectionTrace.started) / 1000).toFixed(1)}s: ${stage}`);
  connectionTrace.stages = connectionTrace.stages.slice(-16);
  const progress = $('#cConnectStage');
  if (progress) { progress.textContent = stage; progress.hidden = !S.connecting; }
  renderConnectionDetails();
}
function renderConnectionDetails() {
  const details = $('#connectionDetails');
  if (!details) return;
  // Deliberately omit relay addresses, paths, credentials, TOTP and WS protocols.
  details.textContent = [
    `Weave: ${CONFIG.version}`, `Page scheme: ${location.protocol}`, `Origin type: ${location.origin === 'null' ? 'opaque (null)' : 'non-opaque'}`,
    `Secure context: ${globalThis.isSecureContext === true}`, `WebCrypto: ${globalThis.crypto?.subtle ? 'available' : 'unavailable'}`,
    `Browser: ${navigator.userAgent}`, '', ...connectionTrace.stages,
  ].join('\n');
}
function initConnectionDetails() {
  renderConnectionDetails();
  $('#connectionDiagnostics')?.addEventListener('toggle', renderConnectionDetails);
  $('#btnCopyConnectionDetails')?.addEventListener('click', async () => {
    const details = $('#connectionDetails'), status = $('#connectionCopyStatus');
    try { await navigator.clipboard.writeText(details.textContent); status.textContent = 'Copied. No relay address or credentials are included.'; }
    catch {
      const range = document.createRange(); range.selectNodeContents(details);
      const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
      status.textContent = 'Details selected. Use Copy in the browser menu.';
    }
  });
}

function b64url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// Standard base64 of UTF-8 text (btoa alone throws on non-Latin-1 passwords).
function b64(str) {
  let bin = '';
  for (const b of new TextEncoder().encode(str)) bin += String.fromCharCode(b);
  return btoa(bin);
}
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

function relayUrls(cfg) {
  const host = cfg.host.includes(':') && !cfg.host.startsWith('[') ? `[${cfg.host}]` : cfg.host;
  let path = (cfg.path || '/api').trim();
  if (!path.startsWith('/')) path = '/' + path;
  path = path.replace(/\/+$/, '');
  const port = cfg.port ? ':' + cfg.port : '';
  return {
    ws: `${cfg.tls ? 'wss' : 'ws'}://${host}${port}${path}`,
    http: `${cfg.tls ? 'https' : 'http'}://${host}${port}${path}`,
  };
}

// Build the credential string. With "auto", ask the relay which hash it wants
// (POST /api/handshake needs no auth) and hash locally so the password itself
// never crosses the wire. `forcePlain` skips hashing (clock-drift fallback).
async function buildCredentials(cfg, httpBase, forcePlain = false, timeout = 5000, report = false) {
  const plain = 'plain:' + cfg.password;
  if (forcePlain || cfg.auth === 'plain' || !globalThis.crypto?.subtle) {
    if (report) connectionStage(globalThis.crypto?.subtle ? 'Using plain authentication' : 'WebCrypto unavailable; using plain authentication');
    return plain;
  }
  if (report) connectionStage('Negotiating authentication with relay');
  let hs;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await networkFetch(httpBase + '/handshake', {
      method: 'POST', signal: ctl.signal,
      body: JSON.stringify({ password_hash_algo: ['pbkdf2+sha512', 'pbkdf2+sha256', 'sha512', 'sha256', 'plain'] }),
    });
    if (report) connectionStage('Handshake HTTP ' + res.status);
    if (!res.ok) return plain;
    hs = await res.json();
  } catch {
    if (report) connectionStage('Handshake unavailable; falling back to plain authentication');
    return plain;
  }
  finally { clearTimeout(t); }
  const algo = hs.password_hash_algo;
  if (!algo) throw new Error('The relay does not accept any password hash algorithm this client supports.');
  if (algo === 'plain') return plain;
  if (report) connectionStage('Preparing hashed authentication');
  const salt = String(Math.floor(Date.now() / 1000));
  const enc = new TextEncoder();
  const sha = algo.endsWith('sha512') ? 'SHA-512' : 'SHA-256';
  if (algo.startsWith('pbkdf2')) {
    const iters = hs.password_hash_iterations || 100000;
    const key = await crypto.subtle.importKey('raw', enc.encode(cfg.password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: sha, salt: enc.encode(salt), iterations: iters }, key, sha === 'SHA-512' ? 512 : 256);
    return `hash:${algo}:${salt}:${iters}:${hex(bits)}`;
  }
  const digest = await crypto.subtle.digest(sha, enc.encode(salt + cfg.password));
  return `hash:${algo}:${salt}:${hex(digest)}`;
}

// A failed WebSocket upgrade tells the page nothing about why. Ask the relay
// over HTTP with fresh credentials instead: its 401 body says whether the
// password or the timestamp (i.e. the device clock) was rejected.
async function probeRelay(cfg, urls, forcePlain) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const creds = await buildCredentials(cfg, urls.http, forcePlain);
    const res = await networkFetch(urls.http + '/version', { headers: { Authorization: 'Basic ' + b64(creds) }, signal: ctl.signal, cache: 'no-store' });
    if (res.ok) return { reachable: true, ok: true };
    let error = '';
    try { error = (await res.json()).error || ''; } catch {}
    return { reachable: true, ok: false, status: res.status, error };
  } catch { return { reachable: false }; }
  finally { clearTimeout(t); }
}

function loginRejectedHtml(probe, cfg) {
  if (probe.status !== 401) return null;
  if (/timestamp/i.test(probe.error)) {
    return 'The relay rejected the login time. Hashed passwords are salted with your device clock, which must be within ' +
      '<code>relay.network.time_window</code> seconds (default 5) of the relay\'s clock. Correct the clock on this device' +
      (cfg.tls ? ', or set <b>Authentication</b> to <b>Plain password</b> under Advanced.' : '. (Falling back to a plain password is only done automatically over TLS.)');
  }
  if (/password/i.test(probe.error)) return 'Wrong relay password.';
  return 'The relay rejected the login' + (probe.error ? ': ' + esc(probe.error) : '.');
}

function unreachableHtml(cfg, urls, probe) {
  if (!hasNativeRelayTransport() && location.protocol === 'https:' && !cfg.tls) return 'This page is served over HTTPS, so the browser blocks unencrypted <code>ws://</code> connections. Enable TLS on the relay (<code>/relay add tls.api …</code>) or serve Weave over plain HTTP.';
  if (probe.reachable && probe.status === 404) {
    return `The server at <code>${esc(urls.http)}</code> answered, but there's no WeeChat API at that path (404). Check the <b>API path</b> under Advanced. ` +
      'If a reverse proxy sits in front of WeeChat, make sure it forwards the path unchanged: WeeChat only accepts its WebSocket at exactly <code>/api</code>. ' +
      'Tailscale Serve, for example, strips a <code>--set-path</code> prefix, so mount the relay at <code>/</code> instead (see the README).';
  }
  if (probe.reachable && !probe.ok && probe.status >= 500) {
    return `The server at <code>${esc(urls.http)}</code> answered with an error (HTTP ${probe.status}), so a proxy in front of WeeChat couldn't reach it. Check the proxy's target: it should be WeeChat's plain <code>api</code> port (not <code>tls.api</code>), and <code>relay.network.allowed_ips</code> must allow the proxy's address (usually 127.0.0.1).`;
  }
  if (probe.ok && PUBLIC && /^https?:$/.test(location.protocol)) return `The relay accepted the password but refused the WebSocket connection. Most likely it doesn't allow this page's address yet; run this in WeeChat:<br><code>${esc($('#originCmd').textContent)}</code><br>Otherwise, if a reverse proxy sits in front of it, make sure it forwards the <code>Upgrade</code> and <code>Connection</code> headers, and check <code>relay.network.max_clients</code>.`;
  if (probe.ok) return 'The relay accepted the password but refused the WebSocket connection. If a reverse proxy sits in front of it, make sure it forwards the <code>Upgrade</code> and <code>Connection</code> headers. Also check <code>relay.network.websocket_allowed_origins</code> and <code>relay.network.max_clients</code>.';
  let msg = `Could not reach the relay at <code>${esc(urls.ws)}</code>. Check the host and port, and that an <b>api</b> relay is listening (<code>/relay listrelay</code>).`;
  msg += hostHint(cfg.host);
  if (hasNativeRelayTransport()) {
    if (cfg.tls) msg += ' The TLS certificate must be trusted by Android. Check the certificate and the device clock.';
    return msg;
  }
  msg += ' If the relay is on your local network, allow local network access for this Weave site in your browser’s site settings, then tap Connect. Permission granted to another app or website does not apply to Weave.';
  if (cfg.tls) msg += ` If it uses a self-signed certificate, <a href="${esc(urls.http)}/version" target="_blank" rel="noopener">open it in a new tab</a>, accept the warning, then try again.`;
  return msg;
}

// Name-resolution pitfalls that make a relay reachable from one device but
// not another (typically: works on the PC, fails on the phone).
function hostHint(host) {
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':');
  const pageIsLocal = /^(localhost|127\.|\[?::1)/.test(location.hostname);
  if ((h === 'localhost' || h.startsWith('127.') || h === '::1') && !pageIsLocal) {
    return ` <b>${esc(host)}</b> means "this device", so on a phone it points at the phone itself. Use the relay machine's name or IP address instead.`;
  }
  if (h.endsWith('.ts.net')) {
    return ' Tailscale names only resolve when this device uses Tailscale\'s DNS (MagicDNS). Android\'s "Private DNS" or the browser\'s "Use secure DNS" setting bypasses it; try the machine\'s 100.x.x.x Tailscale IP instead.';
  }
  if (!isIp && !h.includes('.')) {
    return ` A short name like <b>${esc(host)}</b> may resolve on one device but not another (phones especially). Try the full name or the IP address.`;
  }
  return '';
}

// DNS may resolve a public-looking name to a LAN address. Only classify literal
// addresses here; leave DNS classification and the permission prompt to the browser.
function relayAddressSpace(host) {
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127\./.test(h)) return 'loopback';
  if (h.endsWith('.local') || /^(f[cd][\da-f]{2}:|fe[89ab][\da-f]:)/.test(h)) return 'local';
  const ip = h.split('.').map(Number);
  if (ip.length === 4 && ip.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
    return ip[0] === 10 || (ip[0] === 172 && ip[1] >= 16 && ip[1] <= 31) ||
      (ip[0] === 192 && ip[1] === 168) || (ip[0] === 169 && ip[1] === 254) ? 'local' : 'public';
  }
  return 'unknown';
}

async function relayNetworkPermission(cfg) {
  const space = relayAddressSpace(cfg.host);
  if (hasNativeRelayTransport()) return { space, states: [] };
  if (space === 'public' || new URL(relayUrls(cfg).http).origin === location.origin) return { space, states: [] };
  const names = space === 'unknown' ? ['local-network', 'loopback-network'] : [space + '-network'];
  const states = await Promise.all(names.map(async name => {
    try { return (await navigator.permissions.query({ name })).state; }
    catch { return 'unsupported'; } // Never query the legacy name: older Chrome can crash.
  }));
  return { space, states };
}

const NETWORK_PERMISSION_HELP = 'Local network access is blocked. Allow local network access for this Weave site in your browser’s site settings, then tap Connect. In Chrome on Android: Settings → Site settings → Local network access. The Android permission for Chrome itself is separate.';

async function connect(cfg, { forcePlain = S.forcePlain, userInitiated = false } = {}) {
  if (userInitiated || !connectionTrace.stages.length) { connectionTrace.started = Date.now(); connectionTrace.stages = []; }
  clearTimeout(S.reconnectTimer);
  clearInterval(S.countdown);
  if (cfg.totpEnabled && (!cfg.tls || !/^[0-9]{6}$/.test(cfg.totp || ''))) {
    return connectFailed('TOTP requires TLS and a fresh six-digit authenticator code.');
  }
  S.cfg = cfg;
  S.userClosed = false;
  S.connecting = true;
  connectionStage('Checking browser network permission');
  setConnStatus('busy', S.everConnected ? 'Reconnecting…' : 'Connecting…');
  const urls = relayUrls(cfg);
  const permission = await relayNetworkPermission(cfg);
  connectionStage('Network permission: ' + (permission.states.join(', ') || 'not required for detected address'));
  if (S.userClosed) { S.connecting = false; return; }
  const knownLocal = ['local', 'loopback'].includes(permission.space);
  if (knownLocal && permission.states.includes('denied')) {
    S.connecting = false;
    return connectFailed(NETWORK_PERMISSION_HELP);
  }
  const mayPrompt = permission.states.some(state => state === 'prompt' || state === 'unsupported');
  // Unknown DNS names may be public: do not disable their automatic login just
  // because an unrelated LAN permission has never been granted to this site.
  if (!userInitiated && !S.everConnected && knownLocal && permission.states.includes('prompt')) {
    S.connecting = false;
    return connectFailed('Tap Connect to continue. If your relay is on the local network, allow access when the browser asks so Weave can reach it.');
  }
  const waitingForPermission = !S.everConnected && mayPrompt;
  $('#cNetworkHint').hidden = !waitingForPermission;
  let creds;
  try { creds = await buildCredentials(cfg, urls.http, forcePlain, waitingForPermission ? 60000 : 5000, true); }
  catch (e) { S.connecting = false; return connectFailed(esc(e.message)); }
  if (S.userClosed) { S.connecting = false; return; }   // disconnected while hashing
  connectionStage(creds.startsWith('hash:') ? 'Authentication: hashed' : 'Authentication: plain');
  const afterHandshake = await relayNetworkPermission(cfg);
  if (knownLocal && afterHandshake.states.includes('denied')) {
    S.connecting = false;
    return connectFailed(NETWORK_PERMISSION_HELP);
  }

  let ws;
  connectionStage('Opening WebSocket connection');
  try {
    const protocols = ['api.weechat', 'base64url.bearer.authorization.weechat.' + b64url(creds)];
    if (cfg.totpEnabled) protocols.push('totp.weechat.' + cfg.totp);
    ws = networkSocket(urls.ws, protocols);
  } catch (e) { S.connecting = false; return connectFailed(esc('Could not open WebSocket: ' + e.message)); }
  S.ws = ws;
  let opened = false;
  clearTimeout(S.connectTimer);
  S.connectTimer = setTimeout(() => {
    if (!opened && S.ws === ws) { connectionStage('WebSocket connection timed out'); dropConnection(); }
  }, waitingForPermission ? 60000 : 12000);
  ws.onerror = () => { if (S.ws === ws) connectionStage('Browser reported a WebSocket error'); };

  ws.onopen = () => {
    if (S.ws !== ws) return;
    opened = true;
    clearTimeout(S.connectTimer);
    S.connecting = false;
    S.connected = true;
    connectionStage('Connected');
    $('#cNetworkHint').hidden = true;
    S.reconnectDelay = 1000;
    S.failures = 0;
    if (forcePlain && !S.forcePlain && cfg.auth !== 'plain') {
      S.forcePlain = true;
      toast(`Your device clock looks wrong, so hashed login was rejected. Signed in with the plain password ${cfg.tls ? 'over TLS' : 'without TLS'} instead.`, { ms: 9000 });
    }
    onConnected();
  };
  ws.onmessage = e => {
    if (S.ws !== ws) return;
    let data;
    try { data = JSON.parse(e.data.replace(BIG_ID_RE, '"$1":"$2"')); } catch { return; }
    if (Array.isArray(data)) data.forEach(handleMessage); else handleMessage(data);
  };
  ws.onclose = event => {
    if (S.ws !== ws) return;
    connectionStage('WebSocket closed (code ' + (Number(event?.code) || 0) + ')');
    clearTimeout(S.connectTimer);
    S.ws = null;
    S.connecting = false;
    const wasConnected = S.connected;
    S.connected = false;
    resetIrcTools();
    resetSmartFilter();
    resetNickStyle();
    stopHeartbeat();
    rejectPending();
    if (S.userClosed) return;
    if (opened) {
      if (wasConnected) toast('Connection to relay lost', { error: true });
      scheduleReconnect();
    } else {
      handleConnectFailure(cfg, urls, { hashed: creds.startsWith('hash:'), forcePlain });
    }
  };
}

async function handleConnectFailure(cfg, urls, { hashed, forcePlain }) {
  const permission = await relayNetworkPermission(cfg);
  if (S.userClosed || S.ws || S.connecting) return;
  if (cfg.totpEnabled) {
    cfg.totp = '';
    $('#cTotp').value = '';
    backToLogin('TOTP login failed. Enter a fresh code and check your password and device clock. Browser TOTP requires WeeChat 5.0.0 with WebSocket TOTP support, or a TOTP-compatible proxy for older relays.');
    $('#cTotp').focus();
    return;
  }
  const probe = await probeRelay(cfg, urls, forcePlain);
  if (S.userClosed || S.ws || S.connecting) return;   // superseded while probing
  if (!probe.reachable && permission.states.includes('denied')) return connectFailed('If this relay is on your local network, access may be blocked. ' + NETWORK_PERMISSION_HELP);
  // Clock drift: over TLS it's safe to retry once with the plain password.
  if (probe.status === 401 && /timestamp/i.test(probe.error) && hashed && cfg.tls && cfg.auth === 'auto' && !forcePlain) {
    return connect(cfg, { forcePlain: true });
  }
  const rejected = loginRejectedHtml(probe, cfg);
  if (rejected) return backToLogin(rejected);   // retrying can't fix a bad login
  if (!S.everConnected) return connectFailed(unreachableHtml(cfg, urls, probe));
  S.failures++;
  scheduleReconnect();
}

function connectFailed(html) {
  connectionStage('Connection failed');
  $('#cConnectStage')?.setAttribute('hidden', '');
  $('#cNetworkHint').hidden = true;
  setConnStatus('bad', 'Offline');
  showScreen('connect');
  setConnecting(false);
  const box = $('#cError');
  box.innerHTML = html;
  box.hidden = false;
}

const STUCK_AFTER = 5;   // failed reconnects before we say so and offer the login screen
function scheduleReconnect() {
  if (S.cfg?.totpEnabled) {
    S.cfg.totp = '';
    $('#cTotp').value = '';
    backToLogin('Enter a fresh authenticator code to reconnect (TOTP).');
    $('#cTotp').focus();
    return;
  }
  clearTimeout(S.reconnectTimer);
  clearInterval(S.countdown);
  const delay = S.reconnectDelay * (0.8 + Math.random() * 0.4);
  S.reconnectDelay = Math.min(S.reconnectDelay * 2, 30000);
  S.reconnectAt = Date.now() + delay;
  const stuck = S.failures >= STUCK_AFTER;
  const tick = () => {
    const secs = Math.max(0, Math.ceil((S.reconnectAt - Date.now()) / 1000));
    setConnStatus(stuck ? 'bad' : 'busy', stuck ? 'Unreachable' : 'Reconnecting…', `retry in ${secs}s`);
    showBanner(stuck ? `Still can't reach the relay — retrying in ${secs}s` : `Connection lost — reconnecting in ${secs}s`, { login: stuck });
  };
  tick();
  S.countdown = setInterval(tick, 1000);
  S.reconnectTimer = setTimeout(() => { clearInterval(S.countdown); showBanner('Reconnecting…', { login: stuck }); connect(S.cfg); }, delay);
}

function reconnectNow() {
  if (S.connected || S.connecting || S.ws || !S.cfg) return;
  clearTimeout(S.reconnectTimer);
  clearInterval(S.countdown);
  showBanner('Reconnecting…', { login: S.failures >= STUCK_AFTER });
  connect(S.cfg);
}

// Called when the tab comes back or the network changes: a sleeping device
// often has a dead socket the browser hasn't noticed yet.
function checkConnection() {
  if (S.connected) checkAlive(5000);
  else if (S.everConnected && !S.userClosed && S.cfg) reconnectNow();
}

/* ─── Heartbeat ────────────────────────────────────────────────────────── */
const PING_EVERY = 30000, PING_TIMEOUT = 10000;
function startHeartbeat() {
  stopHeartbeat();
  S.pingTimer = setInterval(() => checkAlive(PING_TIMEOUT), PING_EVERY);
}
function stopHeartbeat() { clearInterval(S.pingTimer); S.pingTimer = null; S.pinging = false; }
function checkAlive(timeout) {
  const ws = S.ws;
  if (!S.connected || !ws || S.pinging) return;
  S.pinging = true;
  request('POST', '/api/ping', { data: 'keepalive' }, timeout)
    .catch(() => { if (S.ws === ws) dropConnection(); })
    .finally(() => { if (S.ws === ws) S.pinging = false; });
}
// Handle the socket as closed right away: on a dead network the browser can
// take minutes to fire the close event.
function dropConnection() {
  const ws = S.ws;
  if (!ws) return;
  ws.onclose();
  try { ws.close(); } catch {}
}

function rejectPending() {
  for (const [, p] of S.pending) { clearTimeout(p.timer); p.reject(new Error('Disconnected')); }
  S.pending.clear();
}

function teardown() {
  resetIrcTools();
  S.userClosed = true;
  S.everConnected = false;
  S.connecting = false;
  S.failures = 0;
  clearTimeout(S.reconnectTimer);
  clearInterval(S.countdown);
  clearTimeout(S.connectTimer);
  stopHeartbeat();
  if (S.ws) { const ws = S.ws; S.ws = null; try { ws.close(1000); } catch {} }
  S.connected = false;
  resetSmartFilter();
  resetNickStyle();
  rejectPending();
  S.buffers.clear();
  S.active = null;
  showBanner(null);
  closeDrawers();
  document.title = 'Weave';
  updateFavicon();
}

// Back to the login form, keeping what's typed there; optionally with an error.
function backToLogin(html) {
  teardown();
  if (html) connectFailed(html);
  else { setConnStatus('', 'Offline'); showScreen('connect'); setConnecting(false); }
  $('#cPass').focus();
  $('#cPass').select();
}

function disconnect() {
  teardown();
  const c = store.get('conn', {});
  c.auto = false;
  store.set('conn', c);
  $('#cAuto').checked = false;
  setConnStatus('', 'Offline');
  showScreen('connect');
  setConnecting(false);
}

function send(obj) {
  if (S.ws && S.ws.readyState === WebSocket.OPEN) { S.ws.send(JSON.stringify(obj)); return true; }
  return false;
}

function request(method, path, body, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const id = 'r' + (++S.seq);
    const msg = { request: `${method} ${path}`, request_id: id };
    if (body !== undefined) msg.body = body;
    if (!send(msg)) return reject(new Error('Not connected'));
    const timer = setTimeout(() => { S.pending.delete(id); reject(new Error('Request timed out')); }, timeout);
    S.pending.set(id, { resolve, reject, timer });
  });
}

function sendInput(buf, command) {
  const whois = trackWhois(buf, command);
  return request('POST', '/api/input', { buffer_name: buf.name, command }).catch(e => {
    cancelWhois(whois);
    toast(e.message || 'Command failed', { error: true });
  });
}

function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.request_id && S.pending.has(msg.request_id)) {
    const p = S.pending.get(msg.request_id);
    S.pending.delete(msg.request_id);
    clearTimeout(p.timer);
    if (msg.code >= 400) p.reject(Object.assign(new Error(msg.body?.error || msg.message || 'Error ' + msg.code), { msg }));
    else p.resolve(msg);
    return;
  }
  if (msg.code === 0 && msg.event_name) handleEvent(msg);
}

function onConnected() {
  resetIrcTools();
  const first = !S.everConnected;
  S.quitting = false;
  S.everConnected = true;
  S.noTyping = false;
  resetSmartFilter();
  resetNickStyle();
  S.smartFilterTimer = setInterval(refreshFilterState, 15000);
  S.cmdNames = null;   // the relay's command list (palette), fetched again on first use
  S.otrPlugin = null; S.otrProbing = false;   // whether the relay's WeeChat has the otr plugin
  const cfg = S.cfg;
  const saved = { host: cfg.host, port: cfg.port, tls: cfg.tls, path: cfg.path, auth: cfg.auth, totpEnabled: !!cfg.totpEnabled, remember: cfg.remember, auto: cfg.totpEnabled ? false : cfg.auto };
  if (!nativeSecrets) { if (cfg.remember) saved.password = cfg.password; }
  else if (cfg.remember) nativeSecrets.set(secretKey(cfg), cfg.password).catch(() => toast('Could not save the password in the Keychain', { error: true }));
  else nativeSecrets.del(secretKey(cfg)).catch(() => {});
  if (cfg.totpEnabled) { cfg.totp = ''; $('#cTotp').value = ''; }
  store.set('conn', saved);
  setConnecting(false);
  showBanner(null);
  if (!first) toast('Reconnected');
  setConnStatus('ok', 'Connected', `${cfg.host}${cfg.port ? ':' + cfg.port : ''}`);

  // Sent back-to-back: the relay answers in order, so the buffer list is in
  // place before any sync event can arrive.
  request('GET', '/api/version').then(r => { S.version = r.body; renderAbout(); }).catch(() => {});
  // Only a short preview per buffer and no member lists: a buffer's history
  // and members load when it's first opened (ensureLoaded), which keeps
  // startup light for accounts with many or very large channels.
  request('GET', `/api/buffers?lines=-${PREVIEW_LINES}&nicks=false&colors=ansi`).then(r => onBuffersLoaded(r.body || [])).catch(e => toast('Failed to load buffers: ' + e.message, { error: true }));
  request('GET', '/api/hotlist').then(r => applyHotlist(r.body || [])).catch(() => {});
  request('POST', '/api/sync', { sync: true, nicks: true, input: false, typing: true, colors: 'ansi',
    options: ['irc.look.smart_filter', ...NICK_STYLE_OPTIONS, 'weechat.palette.*'] }).catch(e => console.warn('[weave] sync failed:', e.message))
    .then(() => Promise.all([readSmartFilter(), readNickStyle()])).catch(() => {});

  startHeartbeat();
}
