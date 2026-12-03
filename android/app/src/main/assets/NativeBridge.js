// Loaded before the shared app, only from the bundled app origin.
(() => {
  'use strict';
  const pending = new Map();
  const networkEvents = new Map();
  let sequence = 0;
  const call = (type, fields = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('Android did not respond')); }, type === 'httpSend' ? 30 * 60 * 1000 : 60000);
    pending.set(id, { resolve, reject, timer });
    try { window.weaveAndroid.postMessage(JSON.stringify({ ...fields, type, id })); }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
  window.weaveAndroid.onmessage = event => {
    let response;
    try { response = JSON.parse(event.data); } catch { return; }
    if (response.network) { networkEvents.get(response.network.requestId)?.(response.network); return; }
    const request = pending.get(response.id);
    if (!request) return;
    pending.delete(response.id); clearTimeout(request.timer);
    if (response.error) request.reject(new Error(response.error));
    else request.resolve(response.result);
  };

  const networkSession = [...crypto.getRandomValues(new Uint8Array(12))].map(n => n.toString(16).padStart(2, '0')).join('');
  const requestId = () => networkSession + '-' + (++sequence);
  const encodeChunk = bytes => {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 16384) binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
    return btoa(binary);
  };
  // Blob parts keep large multipart bodies out of JavaScript strings. Only a
  // bounded chunk crosses the message bridge at a time; Kotlin stages to disk.
  const requestBody = body => {
    if (body instanceof FormData) {
      const boundary = 'weave-' + requestId();
      const quote = value => String(value).replace(/[\r\n"]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
      const parts = [];
      for (const [name, value] of body) {
        parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="${quote(name)}"`);
        if (value instanceof Blob) {
          parts.push(`; filename="${quote(value.name || 'blob')}"\r\nContent-Type: ${value.type || 'application/octet-stream'}\r\n\r\n`, value, '\r\n');
        } else parts.push('\r\n\r\n', String(value).replace(/\r\n|\r|\n/g, '\r\n'), '\r\n');
      }
      parts.push(`--${boundary}--\r\n`);
      return new Blob(parts, { type: 'multipart/form-data; boundary=' + boundary });
    }
    if (body instanceof Blob) return body;
    if (body instanceof URLSearchParams) return new Blob([body.toString()], { type: 'application/x-www-form-urlencoded;charset=UTF-8' });
    return new Blob([body], { type: typeof body === 'string' ? 'text/plain;charset=UTF-8' : '' });
  };
  async function nativeFetch(url, { method = 'GET', headers = {}, body, signal, onProgress } = {}) {
    const id = requestId(), target = new URL(url, location.href), normalizedHeaders = new Headers(headers);
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.hash) throw new TypeError('Invalid native HTTP URL');
    if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
    let rejectAbort;
    const aborted = new Promise((_, reject) => { rejectAbort = reject; });
    const abort = () => {
      call('httpCancel', { requestId: id }).catch(() => {});
      rejectAbort(signal?.reason || new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', abort, { once: true });
    networkEvents.set(id, event => { if (event.kind === 'progress') onProgress?.(event.loaded); });
    const perform = async () => {
      if (body != null) {
        const blob = requestBody(body);
        const type = normalizedHeaders.get('Content-Type') || blob.type;
        if (type) normalizedHeaders.set('Content-Type', type);
        await call('httpBody', { requestId: id, size: blob.size, contentType: type });
        for (let offset = 0; offset < blob.size; offset += 256 * 1024) {
          if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
          const bytes = new Uint8Array(await blob.slice(offset, offset + 256 * 1024).arrayBuffer());
          if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
          await call('httpChunk', { requestId: id, data: encodeChunk(bytes) });
        }
      }
      if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
      const result = await call('httpSend', { requestId: id, url: target.href, method: method.toUpperCase(), headers: Object.fromEntries(normalizedHeaders) });
      const response = new Response(method.toUpperCase() === 'HEAD' || [204, 205, 304].includes(result.status) ? null : result.text,
        { status: result.status, headers: result.headers });
      Object.defineProperty(response, 'url', { value: result.url });
      return response;
    };
    try { return await Promise.race([perform(), aborted]); }
    finally {
      signal?.removeEventListener('abort', abort);
      networkEvents.delete(id);
      call('httpCancel', { requestId: id }).catch(() => {});
    }
  }
  async function nativeUpload(url, body, { onProgress, up } = {}) {
    if (up?.cancelled) throw new DOMException('Upload cancelled', 'AbortError');
    const controller = new AbortController();
    const xhr = { abort: () => controller.abort(new DOMException('Upload cancelled', 'AbortError')) };
    if (up) up.xhr = xhr;
    try {
      const response = await nativeFetch(url, { method: 'POST', body, onProgress, signal: controller.signal });
      return { status: response.status, text: await response.text() };
    } finally { if (up?.xhr === xhr) up.xhr = null; }
  }
  class NativeWebSocket extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
    CONNECTING = 0; OPEN = 1; CLOSING = 2; CLOSED = 3;
    readyState = 0; protocol = ''; extensions = ''; bufferedAmount = 0;
    onopen = null; onmessage = null; onerror = null; onclose = null;
    constructor(url, protocols = []) {
      super();
      this.url = String(new URL(url, location.href));
      if (!/^wss?:$/.test(new URL(this.url).protocol)) throw new SyntaxError('Expected a WebSocket URL');
      if (new URL(this.url).hash) throw new SyntaxError('WebSocket URL must not have a fragment');
      const names = typeof protocols === 'string' ? [protocols] : [...protocols];
      if (new Set(names).size !== names.length || names.some(name => !/^[!#$%&'*+.^_`|~0-9a-zA-Z-]+$/.test(name))) throw new SyntaxError('Invalid WebSocket subprotocol');
      this._id = requestId();
      networkEvents.set(this._id, event => {
        if (event.kind === 'open') {
          if (this.readyState !== 0) return;
          this.readyState = 1; this.protocol = event.protocol; this._emit(new Event('open'));
        } else if (event.kind === 'message' && this.readyState === 1) this._emit(new MessageEvent('message', { data: event.data }));
        else if (event.kind === 'error') this._emit(new Event('error'));
        else if (event.kind === 'close') this._closed(event.code, event.reason, event.wasClean);
      });
      call('wsOpen', { requestId: this._id, url: this.url, protocols: names }).catch(() => {
        this._emit(new Event('error')); this._closed(1006, 'Connection failed', false);
      });
    }
    _emit(event) { this.dispatchEvent(event); this['on' + event.type]?.call(this, event); }
    _closed(code, reason, wasClean) {
      if (this.readyState === 3) return;
      this.readyState = 3; networkEvents.delete(this._id);
      this._emit(new CloseEvent('close', { code, reason, wasClean }));
    }
    send(data) {
      if (this.readyState === 0) throw new DOMException('WebSocket is connecting', 'InvalidStateError');
      if (this.readyState !== 1) return;
      if (typeof data !== 'string') throw new TypeError('Native relay sockets support text messages');
      call('wsSend', { requestId: this._id, data }).catch(() => this._emit(new Event('error')));
    }
    close(code = 1000, reason = '') {
      if (code !== 1000 && !(code >= 3000 && code <= 4999)) throw new DOMException('Invalid close code', 'InvalidAccessError');
      if (new TextEncoder().encode(reason).length > 123) throw new SyntaxError('Close reason is too long');
      if (this.readyState >= 2) return;
      const connecting = this.readyState === 0;
      this.readyState = 2;
      call('wsClose', { requestId: this._id, code, reason, connecting }).catch(() => this._closed(1006, 'Connection failed', false));
    }
  }
  window.__weaveNetwork = { fetch: nativeFetch, upload: nativeUpload, WebSocket: NativeWebSocket };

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
    $('#publicSetup .checklist li').textContent = 'A WebSocket relay: TLS (wss://) is recommended and needs a certificate trusted by Android. For a plain relay (ws://), turn off Use TLS. Plain connections send traffic without TLS encryption.';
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
