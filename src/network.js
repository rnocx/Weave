/* Optional host transports. A browser keeps its own fetch, XHR and WebSocket
   implementations; native shells can supply networking outside the WebView. */
const hasNativeRelayTransport = () => typeof window.__weaveNetwork?.WebSocket === 'function';
function networkFetch(url, options) {
  return window.__weaveNetwork?.fetch ? window.__weaveNetwork.fetch(url, options) : fetch(url, options);
}
function networkSocket(url, protocols) {
  return hasNativeRelayTransport() ? new window.__weaveNetwork.WebSocket(url, protocols) : new WebSocket(url, protocols);
}
