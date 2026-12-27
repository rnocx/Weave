'use strict';
/* ═══════════════════════════════════════════════════════════════════════════
   Utilities
   ═══════════════════════════════════════════════════════════════════════════ */
const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC_MAP[c]);
const stripAnsi = s => String(s ?? '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const STORE_PREFIX = 'weave.';
// This app was called Weave before; carry its saved settings over once.
try {
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith('weecli.')) continue;
    const nk = STORE_PREFIX + k.slice(7);
    if (localStorage.getItem(nk) == null) localStorage.setItem(nk, localStorage.getItem(k));
    localStorage.removeItem(k);
  }
} catch {}
const store = {
  get(k, d) { try { const v = localStorage.getItem(STORE_PREFIX + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(STORE_PREFIX + k, JSON.stringify(v)); } catch {} },
  del(k)    { try { localStorage.removeItem(STORE_PREFIX + k); } catch {} },
};
// The remembered relay password. A host app can offer a safer place than
// localStorage by defining window.__weaveSecrets = { get, set, del, label }
// (async, keyed by "host:port"); the Mac app uses the Keychain.
const nativeSecrets = window.__weaveSecrets || null;
const secretKey = c => `${c.host}:${c.port || ''}`;
async function loadPassword(saved) {
  if (!saved?.host) return '';
  if (!nativeSecrets) return saved.password || '';
  if (saved.password) {   // saved before the host app had a keychain: move it there
    const pw = saved.password;
    try { await nativeSecrets.set(secretKey(saved), pw); delete saved.password; store.set('conn', saved); } catch {}
    return pw;
  }
  return saved.remember ? (await nativeSecrets.get(secretKey(saved)).catch(() => '')) || '' : '';
}

const ICONS = {
  user: '<path d="M19 21v-2a7 7 0 0 0-14 0v2"/><circle cx="12" cy="7" r="4"/>',
  github: '<path d="M9 19c-4.3 1.3-4.3-2.2-6-2.7m12 5v-3.4a3 3 0 0 0-.8-2.3c2.7-.3 5.6-1.3 5.6-6A4.7 4.7 0 0 0 18.5 6a4.3 4.3 0 0 0-.1-3.6s-1-.3-3.7 1.4a12.8 12.8 0 0 0-6.7 0C5.4 2.1 4.4 2.4 4.4 2.4A4.3 4.3 0 0 0 4.3 6 4.7 4.7 0 0 0 3 9.6c0 4.7 2.9 5.7 5.6 6a3 3 0 0 0-.8 2.3v3.4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  hash: '<path d="M5 9h14M4 15h14M10 3 8 21M16 3l-2 18"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  term: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  users: '<path d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1"/><circle cx="9" cy="7" r="3.5"/><path d="M22 19v-1a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
  power: '<path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>',
  send: '<path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  down: '<path d="M12 5v14M5 12l7 7 7-7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
  msg: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  kick: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowL: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  dot: '<circle cx="12" cy="12" r="2.5"/>',
  chevUp: '<path d="m6 15 6-6 6 6"/>',
  chevDown: '<path d="m6 9 6 6 6-6"/>',
  checks: '<path d="M2.5 12.5 7 17 16.5 7.5M11.5 16.5l.5.5 9.5-9.5"/>',
  pin: '<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3-1-6ZM12 15v5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16ZM10 21h4"/>',
  check: '<path d="M5 12.5 10 17.5 19 7"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  quote: '<path d="M10 7H6a2 2 0 0 0-2 2v3h5v5H4M20 7h-4a2 2 0 0 0-2 2v3h5v5h-5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  bellOff: '<path d="M6 16V11a6 6 0 0 1 .8-3M9 5.8A6 6 0 0 1 18 11v5l1.5 2H8M10 21h4M3 3l18 18"/>',
  tab: '<path d="M3 12h13M11 7l5 5-5 5M20 5v14"/>',
  clip: '<path d="m21.4 11.1-8.9 8.9a5.5 5.5 0 0 1-7.8-7.8l8.9-8.9a3.7 3.7 0 0 1 5.2 5.2l-8.9 8.9a1.8 1.8 0 0 1-2.6-2.6l8.2-8.2"/>',
  upload: '<path d="M12 16V4M6.5 9.5 12 4l5.5 5.5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  lockOpen: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
  lockCheck: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3M9.5 15.5l2 2 3.5-4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/>',
};
const ico = (name, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
// The mark: two strands woven into a W — [path, opacity], back strand first.
// Drawn on a 32×32 tile; also rendered to PNG for the app icons (drawAppIcon).
const LOGO_STRANDS = [['M14.86 10 20.75 22 25.5 10', 0.55], ['M6.5 10 11.25 22 17.14 10', 1]];
const LOGO_STROKE = 3;
const LOGO_SVG = '<rect width="32" height="32" rx="9" fill="var(--accent)"/>' + LOGO_STRANDS.map(([d, o]) =>
  `<path d="${d}" stroke="#fff" stroke-opacity="${o}" stroke-width="${LOGO_STROKE}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
function hydrateIcons(root = document) {
  $$('svg[data-i]', root).forEach(s => { s.setAttribute('viewBox', '0 0 24 24'); s.classList.add('i'); s.innerHTML = ICONS[s.dataset.i]; });
  $$('svg[data-logo]', root).forEach(s => { s.innerHTML = LOGO_SVG; });
}

function toast(text, { error = false, ms = 3800, title = '', onClick = null } = {}) {
  const t = document.createElement('div');
  t.className = 'toast' + (error ? ' err' : '') + (onClick ? ' clickable' : '');
  t.innerHTML = `<span class="dot ${error ? 'bad' : 'ok'}"></span><span class="toast-text">${title ? `<b>${esc(title)}</b><br>` : ''}${esc(text)}</span>` +
    `<button class="toast-x" type="button" title="Dismiss" aria-label="Dismiss">${ico('x')}</button>`;
  const remove = () => { t.style.transition = 'opacity .25s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 260); };
  t.querySelector('.toast-x').addEventListener('click', e => { e.stopPropagation(); t.remove(); });
  if (onClick) {
    t.setAttribute('role', 'button');
    t.tabIndex = 0;
    t.addEventListener('click', () => { onClick(); t.remove(); });
  }
  $('#toasts').appendChild(t);
  setTimeout(remove, ms);
  return t;
}

/* ═══════════════════════════════════════════════════════════════════════════
   Settings
   ═══════════════════════════════════════════════════════════════════════════ */
/* ─── Deployment defaults — edit for your install ───────────────────────── */
const CONFIG = {
  version: 'development',                   // stamped from VERSION by the public build
  mode: 'personal',                          // 'personal' or 'public' (anyone connects to their own relay; see PUBLIC-HOSTING.md)
  uploadBackend: 'jirafeau',                 // 'jirafeau', 'litterbox', 'tmpfiles', 'filebin' or 'off'
  uploadUrl: 'https://files.interdo.me/',   // Jirafeau base URL
  uploadTime: 'day',                         // default expiry: minute, hour, day, week, fortnight, month, quarter, year, none
  downloadUrl: '',                           // public mode: link to a zip of the app, for self-hosting
  sourceUrl: 'https://github.com/rnocx/Weave',                             // public mode: link to the source code
};
// The single-file download keeps editable data outside its hashed script.
const deploymentConfig = document.getElementById('weave-config');
if (deploymentConfig) {
  try {
    const overrides = JSON.parse(deploymentConfig.textContent);
    const allowed = ['mode', 'uploadBackend', 'uploadUrl', 'uploadTime', 'downloadUrl', 'sourceUrl'];
    if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides) ||
        Object.entries(overrides).some(([key, value]) => !allowed.includes(key) || typeof value !== 'string') ||
        ('mode' in overrides && !['personal', 'public'].includes(overrides.mode)) ||
        ('uploadBackend' in overrides && !['off', 'jirafeau', 'litterbox', 'tmpfiles', 'filebin'].includes(overrides.uploadBackend))) {
      throw new Error('Invalid deployment settings');
    }
    Object.assign(CONFIG, overrides);
  } catch {
    document.body.textContent = 'Invalid Weave configuration. Check the weave-config JSON block in index.html. Use mode "personal" or "public"; the version is set by the release build.';
    throw new Error('Invalid weave-config JSON');
  }
}
// Native hosts supply their build version before this script runs. Debug
// builds can read live web files while still identifying as development.
const nativeVersion = window.__weaveNativeVersion;
if (typeof nativeVersion === 'string' && /^(development|\d+\.\d+\.\d+)$/.test(nativeVersion)) {
  CONFIG.version = nativeVersion;
  const versionMeta = document.querySelector('meta[name="weave-version"]');
  if (versionMeta) versionMeta.content = nativeVersion;
}
// Public mode: no upload default (nobody uploads to the host's server unless
// they pick a service themselves) and no guessed relay address.
const PUBLIC = CONFIG.mode === 'public';
// A public copy may be served without a frame-ancestors header (GitHub Pages
// can't send one), so refuse to run inside another site's frame: it could
// overlay the connect form and catch relay passwords.
if (PUBLIC && window.top !== window.self) {
  document.body.innerHTML = '<p style="font:16px system-ui,sans-serif;margin:2em;text-align:center">' +
    'Weave can\'t run inside another page. <a target="_blank" rel="noopener noreferrer"></a></p>';
  const a = document.querySelector('a');
  a.href = location.href;
  a.textContent = 'Open it in its own tab';
  throw new Error('Weave refuses to run in a frame');
}

// Colour themes per mode; the palettes are in weave.css ([data-palette]).
const THEMES = {
  dark: { weave: 'Weave', solarized: 'Solarized Dark', gruvbox: 'Gruvbox Dark', catppuccin: 'Catppuccin Mocha', nord: 'Nord',
    dracula: 'Dracula', monokai: 'Monokai', tokyonight: 'Tokyo Night', onedark: 'One Dark', glacier: 'Glacier' },
  light: { weave: 'Weave', solarized: 'Solarized Light', gruvbox: 'Gruvbox Light', catppuccin: 'Catppuccin Latte' },
};
// 'auto' uses the theme's own accent.
const ACCENTS = { indigo: '#6470f3', violet: '#8b5cf6', teal: '#119e9e', green: '#2f9e62', amber: '#d98a10', rose: '#e0527a', slate: '#64748b' };
const DEFAULTS = {
  theme: 'system', darkTheme: 'weave', lightTheme: 'weave', accent: 'auto', font: 'sans', fontSize: '14', density: 'comfortable', clock: '24',
  compactTitlebar: true, macBlockCaret: false, groupMessages: true, openAtMarker: true, hideJoins: false, media: 'click', nicklist: true, privateAvatars: true,
  notify: false, notificationSound: false, unreadOnly: false, nextActivityButton: false, warnDuplicateLinks: true, terminalKeys: false, typing: true, syncRead: true, syncCurrent: false, saveHistory: true,
  privatebinUrl: 'https://0bin.ch/', customCss: '', customCssOn: true,
  uploadBackend: PUBLIC ? 'off' : CONFIG.uploadBackend, litterboxTime: '24h', tmpfilesTime: '1h',
  uploadUrl: PUBLIC ? '' : CONFIG.uploadUrl, uploadTime: CONFIG.uploadTime, uploadPassword: '', uploadOneTime: false, uploadAction: 'insert',
};
const settings = Object.assign({}, DEFAULTS, store.get('settings', {}));
function normalizeFontSize(value) {
  const size = Number(value);
  return String(Number.isFinite(size) && String(value).trim() ? clamp(Math.round(size), 10, 20) : 14);
}
settings.fontSize = normalizeFontSize(settings.fontSize);
// Smart filtering belongs to WeeChat; discard the former local preference.
delete settings.smartFilter;
// Saved before themes existed: indigo was the default then, and is Weave's own
// theme accent now, so follow the theme instead.
if (!('darkTheme' in store.get('settings', {})) && settings.accent === 'indigo') settings.accent = 'auto';
const darkMQ = matchMedia('(prefers-color-scheme: dark)');

function effectiveMode() { return settings.theme === 'system' ? (darkMQ.matches ? 'dark' : 'light') : settings.theme; }
function effectivePalette(mode) { const p = settings[mode + 'Theme']; return THEMES[mode][p] ? p : 'weave'; }
const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Terminal themes make "black" (dark) or "white" (light) nearly the
// background colour. Nudge any of the 16 ANSI colours that would vanish, the
// same way as nick colours.
function fitAnsiPalette(root) {
  for (let i = 0; i < 16; i++) root.style.removeProperty('--a' + i);
  const cs = getComputedStyle(root);
  for (let i = 0; i < 16; i++) {
    const m = /^#([0-9a-f]{6})$/i.exec(cs.getPropertyValue('--a' + i).trim());
    if (!m) continue;
    const n = parseInt(m[1], 16), rgb = [n >> 16, (n >> 8) & 255, n & 255];
    const fit = fitToMode(rgb).map(Math.round);
    if (fit.some((v, k) => v !== rgb[k])) root.style.setProperty('--a' + i, `rgb(${fit.join(',')})`);
  }
}

// User stylesheet from Settings → Custom CSS. It loads last so it wins ties.
// Open the page with ?nocss to skip it when a rule makes the UI unusable.
const CUSTOM_CSS_MAX = 50000;
function applyCustomCss() {
  let el = document.getElementById('customCss');
  if (!el) { el = document.createElement('style'); el.id = 'customCss'; document.head.appendChild(el); }
  const skip = /[?&]nocss\b/.test(location.search);
  el.textContent = settings.customCssOn && !skip ? String(settings.customCss || '').slice(0, CUSTOM_CSS_MAX) : '';
}
function applySettings({ rerender = true } = {}) {
  // Note the reading position before any setting changes the layout.
  const pinned = S.pinned;
  const anchor = rerender && S.active ? captureScrollAnchor() : null;
  applyCustomCss();
  const root = document.documentElement;
  const mode = effectiveMode();
  const palette = effectivePalette(mode);
  const modeChanged = root.dataset.mode !== mode || (root.dataset.palette || 'weave') !== palette;
  root.dataset.mode = mode;
  if (palette === 'weave') delete root.dataset.palette; else root.dataset.palette = palette;
  root.dataset.font = settings.font;
  root.dataset.density = settings.density;
  if (ACCENTS[settings.accent]) {
    root.style.setProperty('--accent', ACCENTS[settings.accent]);
    root.style.setProperty('--on-accent', '#fff');
  } else { root.style.removeProperty('--accent'); root.style.removeProperty('--on-accent'); }
  root.style.setProperty('--fs', settings.fontSize + 'px');
  if (modeChanged) fitAnsiPalette(root);
  $('meta[name=theme-color]').content = cssVar('--bg') || '#111318';
  $('#btnTheme').innerHTML = ico(mode === 'dark' ? 'sun' : 'moon');
  timeFmt = null;
  if (modeChanged) { colorCache.clear(); fgCache.clear(); }
  if (rerender && S.active) {
    renderMessages({ follow: pinned, anchor });
    restoreScrollAnchor(anchor);
    renderNicklist();
    renderHeader();
  }
  renderSidebar();
  updateFavicon();
  if (typeof renderComposer === 'function' && $('#btnAttach')) renderComposer();
  if (rerender) autosize();
}

function saveSettings() { store.set('settings', settings); }

/* ═══════════════════════════════════════════════════════════════════════════
   Colour handling — ANSI (as sent by the relay with colors=ansi) → HTML,
   with theme-aware contrast correction so every nick stays readable.
   ═══════════════════════════════════════════════════════════════════════════ */
const colorCache = new Map();
const CUBE = [0, 95, 135, 175, 215, 255];
function xterm256(n) {
  if (n >= 232) { const v = 8 + (n - 232) * 10; return [v, v, v]; }
  const i = n - 16;
  return [CUBE[Math.floor(i / 36)], CUBE[Math.floor(i / 6) % 6], CUBE[i % 6]];
}
function luminance([r, g, b]) {
  const f = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
// Lighten a colour too dark for dark mode, or darken one too light for light mode.
function fitToMode([r, g, b]) {
  const dark = document.documentElement.dataset.mode === 'dark';
  for (let k = 0; k < 8; k++) {
    const L = luminance([r, g, b]);
    if (dark && L < 0.09) { r += (255 - r) * 0.22; g += (255 - g) * 0.22; b += (255 - b) * 0.22; }
    else if (!dark && L > 0.36) { r *= 0.82; g *= 0.82; b *= 0.82; }
    else break;
  }
  return [r, g, b];
}
function readableRgb(rgb) {
  const key = rgb.join(',');
  let v = colorCache.get(key);
  if (v) return v;
  const [r, g, b] = fitToMode(rgb);
  v = `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
  colorCache.set(key, v);
  return v;
}
function colorCss(c) {
  if (!c) return null;
  if (c.p != null) return `var(--a${c.p})`;
  return readableRgb(c.rgb);
}

// Terminal cells must keep their original colours, including dark fills.
const ANSI_RGB = ['#000000', '#800000', '#008000', '#808000', '#000080', '#800080', '#008080', '#c0c0c0',
  '#808080', '#ff0000', '#00ff00', '#ffff00', '#0000ff', '#ff00ff', '#00ffff', '#ffffff'];
function terminalColorCss(c) {
  return c.p != null ? ANSI_RGB[c.p] : `rgb(${c.rgb.join(',')})`;
}

function isAnsiArt(str) {
  const segments = ansiSegments(str || '');
  const text = segments.map(({ t }) => t).join('');
  if (/[\u2580-\u259f]/.test(text) || (segments.some(({ s }) => s.bg || s.r) && / {2,}/.test(text))) return true;
  // Letter art: each cell is a character coloured like its own background, so
  // there are no block glyphs or spaces to spot. Mostly background-coloured
  // text on a long line is art, and chat text with one highlighted word is not.
  const covered = segments.reduce((n, { t, s }) => n + (s.bg || s.r ? t.length : 0), 0);
  return text.length >= 24 && covered >= text.length * .6;
}

// Parse ANSI SGR sequences into [{t:text, s:style}] segments.
function ansiSegments(str) {
  const out = [];
  const blank = () => ({ fg: null, bg: null, b: 0, d: 0, i: 0, u: 0, r: 0, s: 0 });
  let st = blank();
  const re = /\x1b\[([0-9;]*)([A-Za-z])/g;
  let last = 0, m;
  while ((m = re.exec(str))) {
    if (m.index > last) out.push({ t: str.slice(last, m.index), s: st });
    last = re.lastIndex;
    if (m[2] !== 'm') continue;
    st = { ...st };
    const c = m[1] === '' ? [0] : m[1].split(';').map(Number);
    for (let k = 0; k < c.length; k++) {
      const n = c[k];
      if (n === 0) st = blank();
      else if (n === 1) st.b = 1;
      else if (n === 2) st.d = 1;
      else if (n === 3) st.i = 1;
      else if (n === 4) st.u = 1;
      else if (n === 7) st.r = 1;
      else if (n === 9) st.s = 1;
      else if (n === 22) { st.b = 0; st.d = 0; }
      else if (n === 23) st.i = 0;
      else if (n === 24) st.u = 0;
      else if (n === 27) st.r = 0;
      else if (n === 29) st.s = 0;
      else if (n >= 30 && n <= 37) st.fg = { p: n - 30 };
      else if (n >= 90 && n <= 97) st.fg = { p: n - 82 };
      else if (n === 39) st.fg = null;
      else if (n >= 40 && n <= 47) st.bg = { p: n - 40 };
      else if (n >= 100 && n <= 107) st.bg = { p: n - 92 };
      else if (n === 49) st.bg = null;
      else if ((n === 38 || n === 48) && c[k + 1] === 5) {
        const idx = c[k + 2] | 0;
        const col = idx < 16 ? { p: idx } : { rgb: xterm256(idx) };
        if (n === 38) st.fg = col; else st.bg = col;
        k += 2;
      } else if ((n === 38 || n === 48) && c[k + 1] === 2) {
        const col = { rgb: [c[k + 2] | 0, c[k + 3] | 0, c[k + 4] | 0] };
        if (n === 38) st.fg = col; else st.bg = col;
        k += 4;
      }
    }
  }
  if (last < str.length) out.push({ t: str.slice(last), s: st });
  return out;
}

// First foreground colour found in an ANSI string (used for nick colours).
const fgCache = new Map();   // ANSI colour string → CSS (cleared on theme change)
function ansiFg(str) {
  if (!str) return null;
  if (fgCache.has(str)) return fgCache.get(str);
  let css = null;
  for (const seg of ansiSegments(str + '​')) if (seg.s.fg) { css = colorCss(seg.s.fg); break; }
  fgCache.set(str, css);
  return css;
}

function ansiStyle(str) { return ansiSegments((str || '') + '\u200b').at(-1).s; }

// No lookbehind here: Safari < 16.4 rejects it and the whole script would fail.
const URL_RE = /(\bhttps?:\/\/[^\s<>"'`]+)|(^|[\s(,])(#[^\s,:<>"'`()]*[A-Za-z][^\s,:<>"'`()]*)/g;
const IMG_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)(?:[?#].*)?$/i;
const VID_RE = /\.(mp4|webm|mov|m4v|ogv)(?:[?#].*)?$/i;

function trimUrl(u) {
  // Drop trailing punctuation, keeping balanced parentheses (Wikipedia-style URLs).
  while (/[.,;:!?'"\]]$/.test(u) || (u.endsWith(')') && (u.match(/\(/g) || []).length < (u.match(/\)/g) || []).length)) u = u.slice(0, -1);
  return u;
}

function linkify(text, media = true) {
  let html = '', last = 0, m;
  URL_RE.lastIndex = 0;
  while ((m = URL_RE.exec(text))) {
    if (m[1]) {
      const url = trimUrl(m[1]);
      html += esc(text.slice(last, m.index));
      html += `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`;
      if (media) {
        const kind = IMG_RE.test(url) ? 'img' : VID_RE.test(url) ? 'vid' : null;
        if (kind && settings.media === 'auto') html += mediaHtml(url, kind);
        else if (kind && settings.media === 'click') html += `<button class="media-btn" type="button" data-src="${esc(url)}" data-kind="${kind}">${ico('image')}${kind === 'img' ? 'Image' : 'Video'}</button>`;
      }
      last = m.index + url.length;
      URL_RE.lastIndex = last;
    } else {
      html += esc(text.slice(last, m.index) + m[2]);
      html += `<span class="chan-link" data-chan="${esc(m[3])}">${esc(m[3])}</span>`;
      last = m.index + m[2].length + m[3].length;
    }
  }
  return html + esc(text.slice(last));
}
function mediaHtml(url, kind) {
  return kind === 'img'
    ? `<span class="media"><img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-full="${esc(url)}"></span>`
    : `<span class="media"><video src="${esc(url)}" controls preload="metadata"></video></span>`;
}

function renderAnsi(str, { links = true, media = true, foreground = null, foregroundNick = null, foregroundStyle = null, terminal = false } = {}) {
  if (!str) return '';
  let html = '', offset = 0;
  const nickStart = foregroundNick ? stripAnsi(str).indexOf(foregroundNick) : -1;
  for (const { t, s } of ansiSegments(str)) {
    if (!t) continue;
    const start = clamp(nickStart - offset, 0, t.length);
    const end = clamp(nickStart + (foregroundNick?.length || 0) - offset, 0, t.length);
    const parts = nickStart < 0 ? [[t, foregroundNick ? null : foreground]] :
      [[t.slice(0, start), null], [t.slice(start, end), foreground], [t.slice(end), null]];
    offset += t.length;
    for (const [text, forcedColor] of parts) {
      if (!text) continue;
      let inner = links ? linkify(text, media) : esc(text);
      if (foregroundNick && forcedColor) inner = `<span class="nick offline" data-nick="${esc(foregroundNick)}" title="Not in this channel">${inner}</span>`;
      const override = forcedColor && foregroundStyle;
      const attrs = override ? Object.fromEntries(['b', 'd', 'i', 'u', 'r', 's'].map(key => [key, s[key] || override[key]])) : s;
      let fg = override?.fg || s.fg, bg = override?.bg || s.bg;
      if (attrs.r) { const originalFg = fg; fg = bg || { p: 15 }; bg = originalFg || { p: 0 }; }
      const style = [], cls = [];
      const css = terminal ? terminalColorCss : colorCss;
      if (forcedColor || fg) style.push('color:' + (override?.r ? css(fg) : forcedColor || css(fg)));
      if (bg) style.push('background:' + (terminal ? terminalColorCss(bg) : colorCss(bg)));
      if (attrs.b) cls.push('a-b');
      if (attrs.d) cls.push('a-d');
      if (attrs.i) cls.push('a-i');
      if (attrs.u) cls.push('a-u');
      if (attrs.s) cls.push('a-s');
      html += (style.length || cls.length)
        ? `<span${cls.length ? ` class="${cls.join(' ')}"` : ''}${style.length ? ` style="${style.join(';')}"` : ''}>${inner}</span>`
        : inner;
    }
  }
  return html;
}

// Nick colours as WeeChat paints them in chat, learned from line prefixes
// (the nicklist itself usually just uses the bar's default colour).
const nickColors = new Map();
function learnNickColor(nick, prefix) {
  if (!nick || !prefix) return;
  const segs = ansiSegments(prefix);
  const last = segs[segs.length - 1];
  if (last?.s.fg) nickColors.set(nick, last.s.fg);
}
function nickCss(nick, ansi) {
  return (ansi && ansiFg(ansi)) || (nickColors.has(nick) ? colorCss(nickColors.get(nick)) : null);
}

// Deterministic avatar colour from a name.
function hueColor(name) {
  let h = 0;
  for (const ch of String(name).toLowerCase()) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return `hsl(${h % 360} 55% ${document.documentElement.dataset.mode === 'dark' ? 48 : 52}%)`;
}
function avatar(name, color) {
  const ch = ([...String(name).replace(/^[^\p{L}\p{N}]+/u, '')][0] || '?');
  return `<span class="avatar" style="background:${color || hueColor(name)}">${esc(ch)}</span>`;
}

/* ═══════════════════════════════════════════════════════════════════════════
   State
   ═══════════════════════════════════════════════════════════════════════════ */
const PREVIEW_LINES = 30;   // per buffer at startup; the rest loads when a buffer is first opened
const INIT_LINES = 200;     // lines fetched when a buffer is first opened
const MORE_LINES = 300;     // extra lines per "load older" from the relay
const MAX_LINES = 4000;     // in-memory cap per buffer
const RENDER_WINDOW = 500;  // messages rendered at once; scrolling up reveals more
// Input lines that may carry secrets are never written to localStorage.
const SECRET_RES = [
  /^\/(?:msg|m|query|q|notice|quote)\s+(?:-\S+\s+\S+\s+)*(?:nickserv|ns|chanserv|cs|operserv|os|memoserv|hostserv|q@cserve\S*|x@\S*)\b/i,
  /^\/(?:ns|nickserv|cs|chanserv|os|operserv|ms|memoserv|hs|hostserv)\b/i,
  /^\/(?:secure|oper|pass)\b/i,
  /^\/quote\s+(?:-\S+\s+\S+\s+)*(?:pass|oper|authenticate)\b/i,
  /^\/(?:j|join)\s+(?:-\S+\s+\S+\s+)*\S+\s+\S/i,   // channel key
  /^\/(?:set|server|connect|relay|trigger|alias)\b.*(?:pass|sasl|secret|key|token)/i,   // no \b: matches sasl_password
  /\bidentify\b/i,
];
const isSecret = line => SECRET_RES.some(re => re.test(line.trim()));
// Unsent drafts survive reloads (keyed by buffer name); secrets aren't saved.
const drafts = store.get('drafts', {});
let draftTimer = 0;
function saveDraft(b, text) {
  if (!b) return;
  b.draft = text;
  if (text.trim() && !isSecret(text)) drafts[b.name] = text.slice(0, 5000); else delete drafts[b.name];
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    const names = Object.keys(drafts);
    for (const n of names.slice(0, Math.max(0, names.length - 100))) delete drafts[n];
    store.set('drafts', drafts);
  }, 400);
}

function loadHistory() {
  if (!settings.saveHistory) return [];
  const h = store.get('history', []);
  return Array.isArray(h) ? h.filter(x => typeof x === 'string' && !isSecret(x)) : [];
}

const S = {
  ws: null, cfg: null, connected: false, everConnected: false, userClosed: false,
  seq: 0, pending: new Map(),
  buffers: new Map(),         // id(string) → buffer
  active: null,               // active buffer id
  version: null,
  smartFilter: null, smartFilterBusy: false, smartFilterRead: 0, smartFilterLegacy: false, smartFilterTimer: null,
  reconnectTimer: null, reconnectDelay: 1000, reconnectAt: 0, countdown: null,
  pingTimer: null, pinging: false, hotlistTimer: null, connectTimer: null,
  connecting: false, failures: 0, forcePlain: false,
  pinned: true, newCount: 0,
  ctx: null,                  // render context for incremental appends
  awayMarker: false,
  pendingSwitch: null, restore: null, overlayPushed: false, search: null, keySeq: null, fsetSelY: null,
  drag: null, sidebarPress: null, sidebarPending: false, suppressClick: false, longPressAt: 0, closeConfirm: null, closeConfirmTimer: 0, nlDirty: false,
  history: loadHistory(), histPos: -1, histDraft: '',
  confirmPaste: null,
  comp: null,
};
