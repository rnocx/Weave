// Loaded before the shared app, only from the bundled app origin.
(() => {
  'use strict';
  const pending = new Map();
  let sequence = 0;
  const call = (type, fields = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('Android did not respond')); }, 60000);
    pending.set(id, { resolve, reject, timer });
    try { window.weaveAndroid.postMessage(JSON.stringify({ ...fields, type, id })); }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
  window.weaveAndroid.onmessage = event => {
    let response;
    try { response = JSON.parse(event.data); } catch { return; }
    const request = pending.get(response.id);
    if (!request) return;
    pending.delete(response.id); clearTimeout(request.timer);
    if (response.error) request.reject(new Error(response.error));
    else request.resolve(response.result);
  };

  window.__weaveSecrets = {
    label: 'Remember password (encrypted with Android Keystore)',
    get: account => call('secretGet', { account }),
    set: (account, value) => call('secretSet', { account, value }),
    del: account => call('secretDelete', { account }),
  };

  let permission = 'default';
  const syncPermission = () => call('permissionStatus').then(value => { permission = value; }).catch(() => {});
  syncPermission();
  class AndroidNotification {
    constructor(title, options = {}) {
      this.title = String(title);
      this.body = String(options.body || '');
      this.tag = String(options.tag || `weave-note-${++sequence}`);
      this.onclick = null;
      this.onclose = null;
      call('notify', { title: this.title, body: this.body, tag: this.tag }).catch(() => {});
    }
    close() { call('closeNotification', { tag: this.tag }).catch(() => {}); }
    static get permission() { return permission; }
    static requestPermission(callback) {
      return call('requestPermission').then(value => {
        permission = value;
        if (typeof callback === 'function') callback(value);
        return value;
      });
    }
  }
  Object.defineProperty(window, 'Notification', { value: AndroidNotification, configurable: true, writable: true });

  // Keep external pages outside the WebView that has access to native hooks.
  window.open = url => { call('openExternal', { url: String(new URL(url, location.href)) }).catch(() => {}); return null; };
  Object.defineProperty(navigator, 'share', { configurable: true, value: data => {
    if (!navigator.userActivation?.isActive) return Promise.reject(new DOMException('Sharing needs a user gesture', 'NotAllowedError'));
    if (data?.files?.length) return Promise.reject(new TypeError('File sharing is not supported'));
    return call('share', { title: String(data?.title || ''), text: String(data?.text || ''), url: String(data?.url || '') });
  } });
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: data => !!data && !data.files?.length && !!(data.text || data.url) });

  let bufferToOpen = null, openTimer = null;
  const openPendingBuffer = () => {
    clearTimeout(openTimer);
    if (!bufferToOpen) return;
    if (typeof S !== 'undefined' && S.buffers.has(bufferToOpen)) {
      activate(bufferToOpen); bufferToOpen = null;
    } else openTimer = setTimeout(openPendingBuffer, 500);
  };
  window.__weaveAndroidOpenBuffer = id => { bufferToOpen = String(id); openPendingBuffer(); };
  window.__weaveAndroidResume = () => {
    syncPermission();
    if (typeof checkConnection === 'function') checkConnection();
    openPendingBuffer();
  };
  window.__weaveAndroidBack = () => {
    if (typeof anyOverlayOpen === 'function' && anyOverlayOpen()) {
      closeAllOverlays(); return true;
    }
    return false;
  };

  document.documentElement.classList.add('native-android');
  document.addEventListener('DOMContentLoaded', () => {
    // The local HTTPS origin is an asset address, never a relay to auto-detect.
    if (!store.get('conn', null)) { $('#cHost').value = ''; $('#cPort').value = '9000'; }
    $('#cPrivacy').textContent = 'Settings and history stay on this device. Remembered passwords are encrypted with Android Keystore. Weave connects directly to your relay.';
    $('#publicSetup .checklist li').textContent = 'Secure WebSocket (wss://) with a certificate trusted by Android. Use a publicly trusted certificate or a trusted HTTPS proxy in front of your relay.';
    const renderWebAbout = window.renderAbout;
    window.renderAbout = () => {
      renderWebAbout();
      $('#aboutText').innerHTML = `Weave <b>${esc(CONFIG.version)}</b> for Android.<br>` +
        'Settings, drafts and history stay on this device. Weave connects directly to your relay.<br>' +
        (S.version ? `Connected to WeeChat <b>${esc(S.version.weechat_version)}</b>, relay API <b>${esc(S.version.relay_api_version)}</b>.` : 'Not connected.');
    };
    renderAbout();
    const syncTheme = () => call('theme', { light: document.documentElement.dataset.mode === 'light', background: cssVar('--bg') }).catch(() => {});
    new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode', 'data-palette'] });
    syncTheme();
    call('ready').catch(() => {});
  });
})();
