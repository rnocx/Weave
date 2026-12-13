/* ═══════════════════════════════════════════════════════════════════════════
   Installable app — manifest and icons generated at runtime, so no extra
   files are needed. The manifest is a blob: URL (same origin as the page,
   unlike data:), which lets it name this page as the app's start URL.
   ═══════════════════════════════════════════════════════════════════════════ */
const APP = { manifestUrl: null, prompt: null };
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iP(hone|od|ad)/.test(navigator.platform) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// The logo (see LOGO_SVG) as a PNG. "maskable" fills the whole square and
// keeps the glyph inside the central safe zone that launchers may crop to;
// "square" is for iOS, which rounds the corners itself.
function drawAppIcon(size, { maskable = false, square = false } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = cssVar('--accent') || ACCENTS.indigo;
  if (maskable || square) g.fillRect(0, 0, size, size);
  else {
    g.beginPath();
    if (g.roundRect) g.roundRect(0, 0, size, size, size * 9 / 32); else g.rect(0, 0, size, size);
    g.fill();
  }
  const glyph = maskable ? 0.8 : square ? 0.86 : 1;   // share of the icon the 32-unit logo spans
  const k = size * glyph / 32;
  g.translate(size * (1 - glyph) / 2, size * (1 - glyph) / 2);
  g.scale(k, k);
  g.strokeStyle = cssVar('--on-accent') || '#fff';
  g.lineWidth = LOGO_STROKE;
  g.lineCap = g.lineJoin = 'round';
  for (const [d, o] of LOGO_STRANDS) { g.globalAlpha = o; g.stroke(new Path2D(d)); }
  return c.toDataURL('image/png');
}

function updateAppManifest() {
  $('#appleIcon').href = drawAppIcon(180, { square: true });
  if (!/^https?:$/.test(location.protocol)) return;   // file:// pages can't be installed
  const start = location.origin + location.pathname;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#111318';
  const manifest = {
    id: location.pathname,
    name: 'Weave',
    short_name: 'Weave',
    description: 'Web client for the WeeChat relay',
    start_url: start,
    scope: start.replace(/[^/]*$/, ''),
    display: 'standalone',
    background_color: bg,
    theme_color: bg,
    icons: [
      { src: drawAppIcon(192), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: drawAppIcon(512), sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: drawAppIcon(512, { maskable: true }), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
  let link = $('link[rel="manifest"]');
  if (!link) { link = document.createElement('link'); link.rel = 'manifest'; document.head.appendChild(link); }
  link.href = url;
  if (APP.manifestUrl) URL.revokeObjectURL(APP.manifestUrl);
  APP.manifestUrl = url;
}

// Settings → App: an Install button where the browser offers one (Chrome,
// Edge, Android), instructions on iOS, nothing once running as the app.
function renderInstallRow() {
  const sec = $('#appSec'), btn = $('#btnInstall'), hint = $('#installHint');
  if (isStandalone()) { sec.hidden = true; return; }
  if (APP.prompt) {
    sec.hidden = false; btn.hidden = false;
    hint.textContent = 'Add it to your home screen or desktop. It opens in its own window, without the browser\'s address bar.';
  } else if (!window.isSecureContext) {
    // Browsers only install apps from HTTPS (or localhost) pages.
    sec.hidden = false; btn.hidden = true;
    hint.textContent = `Can't be installed from this address: browsers only install apps served over HTTPS, and this page is plain ${location.protocol.replace(':', '')}. Serve Weave over HTTPS (see the README), then open that address instead.`;
  } else if (isIOS()) {
    sec.hidden = false; btn.hidden = true;
    hint.textContent = 'In Safari, tap Share, then "Add to Home Screen".';
  } else sec.hidden = true;
}

async function installApp() {
  const p = APP.prompt;
  if (!p) return;
  APP.prompt = null;   // a prompt can only be shown once
  p.prompt();
  try { const { outcome } = await p.userChoice; if (outcome === 'accepted') toast('Weave installed'); } catch {}
  renderInstallRow();
}

/* ═══════════════════════════════════════════════════════════════════════════
   Phones: layout detection, back button, swipes, on-screen keyboard
   ═══════════════════════════════════════════════════════════════════════════ */
// Keep in sync with the phone @media rule in the stylesheet.
const PHONE_MQ = matchMedia('(max-width: 760px), (pointer: coarse) and (max-height: 500px)');
const TOUCH_MQ = matchMedia('(hover: none) and (pointer: coarse)');
const isPhone = () => PHONE_MQ.matches;

// Android's back button (and back gestures) should close whatever is open —
// drawer, dialog, menu — instead of leaving the app. Each time something
// opens we make sure one history entry of ours sits on top to absorb "back".
function anyOverlayOpen() {
  return $('#sidebar').classList.contains('open') || $('#nicklist').classList.contains('open') ||
    !!document.querySelector('dialog[open]') || !!popEl;
}
function overlayOpened() {
  if (S.overlayPushed || !(isPhone() || TOUCH_MQ.matches)) return;
  if (history.state?.weaveOverlay) { S.overlayPushed = true; return; }   // reuse the entry a closed overlay left
  history.pushState({ weaveOverlay: true }, '');
  S.overlayPushed = true;
}
function overlaysClosed() { if (!anyOverlayOpen()) S.overlayPushed = false; }
function closeAllOverlays({ keepSettings = false } = {}) {
  closePopover();
  $$(keepSettings ? 'dialog[open]:not(#settingsDlg)' : 'dialog[open]').forEach(d => d.close());
  closeDrawers();
}

// iOS Safari doesn't shrink the layout for the on-screen keyboard; size the
// app to the visible area so the composer stays above the keyboard.
function fitVisualViewport() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement.style;
  root.setProperty('--vv-h', Math.round(vv.height) + 'px');
  root.setProperty('--vv-top', Math.round(vv.offsetTop) + 'px');
}

// Swipe right anywhere in the chat for buffers, left for members.
function initSwipes() {
  let start = null;
  document.addEventListener('touchstart', e => {
    start = null;
    if (e.touches.length !== 1 || !isPhone() || $('#chatScreen').hidden || document.querySelector('dialog[open]')) return;
    if (e.target.closest('textarea, input, .media, .row.free, .pop')) return;
    const t = e.touches[0];
    start = { x: t.clientX, y: t.clientY, at: Date.now() };
  }, { passive: true });
  document.addEventListener('touchend', e => {
    if (!start) return;
    const t = e.changedTouches[0], s0 = start;
    start = null;
    const dx = t.clientX - s0.x, dy = t.clientY - s0.y;
    if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.5 || Date.now() - s0.at > 700) return;
    const sideOpen = $('#sidebar').classList.contains('open'), nlOpen = $('#nicklist').classList.contains('open');
    if (dx > 0) {
      if (nlOpen) closeDrawers();
      else if (!sideOpen) openDrawer('#sidebar');
    } else {
      if (sideOpen) closeDrawers();
      else if (!nlOpen && activeBuf()?.nicklist) openDrawer('#nicklist');
    }
  }, { passive: true });
}
