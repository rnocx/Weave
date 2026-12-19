/* ═══════════════════════════════════════════════════════════════════════════
   Screens, status, drawers
   ═══════════════════════════════════════════════════════════════════════════ */
function showScreen(name) {
  $('#connectScreen').hidden = name !== 'connect';
  $('#chatScreen').hidden = name !== 'chat';
}
function setConnecting(on) {
  const b = $('#cSubmit');
  b.disabled = on;
  b.innerHTML = on ? '<span class="spinner"></span>Connecting…' : 'Connect';
}
function setConnStatus(kind, label, sub) {
  $('#connDot').className = 'dot ' + (kind || '');
  $('#connLabel').textContent = label;
  if (sub !== undefined) $('#connSub').textContent = sub;
  updateSendBtn();
  renderScriptBar();
  renderChannelListBar();
}
function showBanner(text, { login = false } = {}) {
  const bn = $('#banner');
  if (!text) { bn.hidden = true; return; }
  $('#bannerText').textContent = text;
  $('#bannerLogin').hidden = !login;
  bn.hidden = false;
}
function closeDrawers() {
  $('#sidebar').classList.remove('open');
  $('#nicklist').classList.remove('open');
  $('#scrim').hidden = true;
  $('#btnMembers').classList.toggle('on', matchMedia('(min-width: 1081px)').matches && !$('#nicklist').hidden);
  overlaysClosed();
}
function openDrawer(which) {
  closePopover();
  $('#sidebar').classList.remove('open');
  $('#nicklist').classList.remove('open');
  $(which).classList.add('open');
  $('#scrim').hidden = false;
  if (which === '#nicklist') { $('#btnMembers').classList.add('on'); if (S.nlDirty) renderNicklist(); }
  overlayOpened();
}
function renderAbout() {
  const v = S.version;
  $('#verLabel').textContent = v ? 'WeeChat ' + v.weechat_version : '';
  $('#aboutText').innerHTML = `Weave <b>${esc(CONFIG.version)}</b> — a self-contained web client for the WeeChat API relay.<br>` +
    (PUBLIC ? `Served by <b>${esc(location.host || 'this site')}</b>, which stores nothing: settings, drafts and history stay in this browser, and it connects straight to your relay.<br>` : '') +
    (v ? `Connected to WeeChat <b>${esc(v.weechat_version)}</b>, relay API <b>${esc(v.relay_api_version)}</b>.` : 'Not connected.');
  const updates = $('#appUpdateRow');
  if (updates) updates.hidden = !/^https?:$/.test(location.protocol);
}

// Fetch the page and its own assets before leaving the running app. A failed
// download leaves the connection and drafts available for another attempt.
async function refreshApp({ checkOnly = false } = {}) {
  const check = $('#btnCheckUpdate'), refresh = $('#btnRefreshApp'), status = $('#appUpdateStatus');
  if (check.disabled || !/^https?:$/.test(location.protocol)) return;
  check.disabled = refresh.disabled = true;
  status.textContent = checkOnly ? 'Checking for updates…' : 'Downloading app files…';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const url = new URL(location.href);
    const hash = url.hash;
    url.hash = '';
    url.searchParams.set('weave-refresh', Date.now().toString());
    const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error(`Server returned HTTP ${response.status}`);
    const html = new DOMParser().parseFromString(await response.text(), 'text/html');
    const version = html.querySelector('meta[name="weave-version"]')?.content;
    if (!version) throw new Error('This server does not provide Weave update information');
    if (checkOnly) {
      status.textContent = version === CONFIG.version ? `You’re running the server’s current version (${version}).` :
        `Server version: ${version}. You’re running ${CONFIG.version}. Tap Refresh app to load the server’s version.`;
      return;
    }
    // The release HTML versions these URLs. Reload also refreshes unversioned
    // assets on servers that host the source files directly.
    for (const element of html.querySelectorAll('link[rel="stylesheet"][href], script[src]')) {
      const asset = new URL(element.getAttribute('href') || element.getAttribute('src'), response.url);
      if (asset.origin !== location.origin) throw new Error('App files must come from this server');
      const file = await fetch(asset, { cache: 'reload', signal: controller.signal });
      if (!file.ok) throw new Error(`Could not download ${asset.pathname} (HTTP ${file.status})`);
      await file.arrayBuffer();
    }
    saveDraft(activeBuf(), $('#input').value);
    clearTimeout(draftTimer);
    store.set('drafts', drafts);
    status.textContent = 'Reloading Weave…';
    location.replace(url.href + hash);
  } catch (error) {
    status.textContent = (checkOnly ? 'Could not check for updates. ' : 'Could not refresh the app. ') +
      (error.name === 'AbortError' ? 'The server took too long to respond.' : error.message) + ' The current app is still open.';
  } finally {
    clearTimeout(timer);
    check.disabled = refresh.disabled = false;
  }
}
