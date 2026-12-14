// Injected into every page load by the Mac app (WKUserScript, document start).
// weave.js is not changed: this makes the browser APIs it already uses
// (Notification, document.title) reach macOS.
(() => {
  const post = m => window.webkit.messageHandlers.weave.postMessage(m);

  let permission = 'default';
  post({ type: 'permissionStatus' }).then(p => { permission = p; }).catch(() => {});

  const live = new Map();
  let seq = 0;
  class WeaveNotification {
    constructor(title, opts = {}) {
      this.title = String(title);
      this.body = opts.body || '';
      this.tag = opts.tag || '';
      this.onclick = null;
      this._id = ++seq;
      live.set(this._id, this);
      post({ type: 'show', id: this._id, title: this.title, body: this.body, tag: this.tag });
    }
    close() { live.delete(this._id); post({ type: 'close', id: this._id, tag: this.tag }); }
    static get permission() { return permission; }
    static requestPermission(cb) {
      return post({ type: 'requestPermission' }).then(p => { permission = p; if (cb) cb(p); return p; });
    }
  }
  Object.defineProperty(window, 'Notification', { value: WeaveNotification, configurable: true, writable: true });

  // Called by the app when a notification is clicked.
  window.__weaveNotificationClick = id => {
    const n = live.get(id);
    if (!n) return;
    live.delete(id);
    if (typeof n.onclick === 'function') n.onclick(new Event('click'));
  };

  // The remembered relay password lives in the Keychain, not localStorage (see weave.js).
  window.__weaveSecrets = {
    label: 'Remember password (stored in the macOS Keychain)',
    get: account => post({ type: 'secretGet', account }),
    set: (account, value) => post({ type: 'secretSet', account, value }),
    del: account => post({ type: 'secretDelete', account }),
  };

  // ── Look and feel (Mac only) ───────────────────────────────────────────────
  const root = document.documentElement;
  root.classList.add('native-mac');

  // Mac-only stylesheet, served by the app at weave://app/mac.css.
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'weave://app/mac.css';
  root.appendChild(css);

  const $ = s => document.querySelector(s);
  const chatVisible = () => { const c = $('#chatScreen'); return !!c && !c.hidden; };

  // Native layout facts (title bar height, traffic-light width, full screen).
  window.__weaveMacLayout = ({ top, lights, fullscreen }) => {
    root.style.setProperty('--mac-top', top + 'px');
    root.style.setProperty('--mac-lights', lights + 'px');
    root.classList.toggle('mac-fs', !!fullscreen);
  };

  // Menu-bar actions. They drive the page through its own buttons and shortcuts.
  const key = init => document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  const actions = {
    settings:   () => $('#btnSettings').click(),
    switcher:   () => key({ key: 'k', code: 'KeyK', metaKey: true }),
    palette:    () => key({ key: 'P', code: 'KeyP', metaKey: true, shiftKey: true }),
    search:     () => key({ key: 'f', code: 'KeyF', metaKey: true }),
    prev:       () => key({ key: 'ArrowUp', code: 'ArrowUp', altKey: true }),
    next:       () => key({ key: 'ArrowDown', code: 'ArrowDown', altKey: true }),
    unread:     () => key({ key: 'a', code: 'KeyA', altKey: true }),
    markAll:    () => key({ key: 'Escape', code: 'Escape', shiftKey: true }),
    members:    () => { const b = $('#btnMembers'); if (b && !b.hidden) b.click(); },
    theme:      () => $('#btnTheme').click(),
    disconnect: () => $('#btnDisconnect').click(),
  };
  window.__weaveMacAction = name => { if (chatVisible() && actions[name]) actions[name](); };

  // Dragging the window by its top bar, and double-click to zoom.
  const INTERACTIVE = 'button,a,input,textarea,select,label,summary,dialog,[role=button],[contenteditable],.tb-topic,.connect-card';
  document.addEventListener('mousedown', e => {
    if (e.button !== 0 || e.target.closest(INTERACTIVE)) return;
    const inBar = e.target.closest('.topbar, .nl-head') || (e.clientY < 44 && e.target.closest('.sidebar, .connect-screen'));
    if (inBar) post({ type: e.detail > 1 ? 'titlebarDoubleClick' : 'dragWindow' });
  });

  function installBlockCaret(input) {
    const mirror = document.createElement('div');
    mirror.className = 'mac-caret-mirror';
    mirror.setAttribute('aria-hidden', 'true');
    const text = document.createTextNode('');
    mirror.append(text);
    const overlay = document.createElement('div');
    overlay.className = 'mac-caret-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.hidden = true;
    const block = document.createElement('span');
    overlay.append(block);
    document.body.append(mirror, overlay);
    const range = document.createRange();
    const textStyles = ['direction', 'font-family', 'font-size', 'font-style', 'font-weight', 'font-stretch',
      'font-kerning', 'font-variant', 'font-feature-settings', 'font-variation-settings', 'letter-spacing',
      'line-height', 'overflow-wrap', 'padding', 'tab-size', 'text-align', 'text-indent', 'text-transform',
      'white-space', 'word-break', 'word-spacing'];
    let enabled = false, composing = false, frame = 0;

    function hide() {
      overlay.hidden = true;
      input.classList.remove('mac-block-caret');
    }

    function paint() {
      frame = 0;
      if (!enabled || composing || document.hidden || !document.hasFocus() ||
          document.activeElement !== input || input.selectionStart !== input.selectionEnd) {
        hide();
        return;
      }
      const { clientWidth, clientHeight, clientLeft, clientTop, scrollLeft, scrollTop, value, selectionStart } = input;
      if (!clientWidth || !clientHeight) { hide(); return; }
      const style = getComputedStyle(input);
      for (const property of textStyles) mirror.style.setProperty(property, style.getPropertyValue(property));
      mirror.style.width = clientWidth + 'px';
      // Keep the entire value in one text node so wrapping and shaping can use
      // the characters after the insertion point. The marker gives a final
      // empty line, or an empty draft, a measurable caret.
      if (text.data !== value + '\u200b') text.data = value + '\u200b';
      range.setStart(text, selectionStart);
      range.collapse(true);
      const position = range.getBoundingClientRect();
      const bounds = mirror.getBoundingClientRect();
      const x = position.left - bounds.left - scrollLeft;
      const y = position.top - bounds.top - scrollTop;
      if (!position.height || x < -1 || x >= clientWidth || y >= clientHeight || y + position.height <= 0) {
        hide();
        return;
      }
      const box = input.getBoundingClientRect();
      overlay.style.left = box.left + clientLeft + 'px';
      overlay.style.top = box.top + clientTop + 'px';
      overlay.style.width = clientWidth + 'px';
      overlay.style.height = clientHeight + 'px';
      overlay.style.fontFamily = style.fontFamily;
      overlay.style.fontSize = style.fontSize;
      overlay.style.color = style.color;
      block.style.left = Math.max(0, x) + 'px';
      block.style.top = y + 'px';
      block.style.height = position.height + 'px';
      overlay.hidden = false;
      input.classList.add('mac-block-caret');
      for (const animation of block.getAnimations()) animation.currentTime = 0;
    }

    const schedule = () => {
      if (enabled && !frame) frame = requestAnimationFrame(paint);
    };
    for (const event of ['focus', 'input', 'select', 'keyup', 'click', 'scroll']) input.addEventListener(event, schedule);
    input.addEventListener('blur', () => { composing = false; hide(); });
    input.addEventListener('compositionstart', () => { composing = true; hide(); });
    input.addEventListener('compositionend', () => { composing = false; schedule(); });
    document.addEventListener('selectionchange', schedule);
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('focus', schedule);
    window.addEventListener('blur', hide);
    window.addEventListener('resize', schedule);
    const resize = new ResizeObserver(schedule);
    resize.observe(input);
    resize.observe(input.closest('.composer-wrap'));
    // History recall, completion and draft switches update the textarea and
    // autosize it without dispatching an input event.
    new MutationObserver(schedule).observe(input, { attributes: true, attributeFilter: ['style'] });

    return on => {
      enabled = on;
      if (on) schedule();
      else { hide(); text.data = ''; }
    };
  }

  // After weave.js has loaded: offer the macOS accent colour, and keep the
  // window's appearance (vibrancy, traffic lights) in step with the chosen theme.
  const finish = () => {
    // weave.js defaults the host to the page's own host, which here is "app".
    try { const h = $('#cHost'); if (h && !store.get('conn', null) && h.value === location.hostname) h.value = ''; } catch {}
    if (typeof ACCENTS === 'object') ACCENTS.system = window.__weaveMacAccent || '#007aff';
    const blockCaretRow = $('#macBlockCaretRow');
    let syncBlockCaret;
    if (blockCaretRow) blockCaretRow.hidden = false;
    const sync = () => {
      let mode = null;   // follow the system
      try { if (settings.theme !== 'system') mode = effectiveMode(); } catch {}
      post({ type: 'appearance', mode });
      if (blockCaretRow) {
        const enabled = settings.macBlockCaret === true;
        if (enabled && !syncBlockCaret) syncBlockCaret = installBlockCaret($('#input'));
        syncBlockCaret?.(enabled);
      }
    };
    if (typeof applySettings === 'function') {
      const orig = applySettings;
      window.applySettings = function () { const r = orig.apply(this, arguments); sync(); return r; };
      applySettings({ rerender: false });   // re-resolve an already-chosen "system" accent
    }
    sync();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', finish); else finish();

  // The Mac's accent colour changed (System Settings → Appearance).
  window.__weaveMacSetAccent = hex => {
    window.__weaveMacAccent = hex;
    if (typeof ACCENTS === 'object') {
      ACCENTS.system = hex;
      try { if (settings.accent === 'system') applySettings({ rerender: false }); } catch {}
    }
  };
})();
