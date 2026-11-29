// A small synthesized tone keeps downloads self-contained. Audio starts only
// after a user gesture; suspended/background contexts are allowed to stay silent.
let notificationAudio = null, lastNotificationTone = 0;
function prepareNotificationAudio() {
  if (!settings.notificationSound) return;
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    if (!notificationAudio || notificationAudio.state === 'closed') notificationAudio = new Audio();
    if (notificationAudio.state === 'suspended') notificationAudio.resume().catch(() => {});
  } catch {}
}
function playNotificationTone() {
  if (!settings.notificationSound || notificationAudio?.state !== 'running' || Date.now() - lastNotificationTone < 1500) return;
  lastNotificationTone = Date.now();
  try {
    const c = notificationAudio, t = c.currentTime, oscillator = c.createOscillator(), gain = c.createGain();
    oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(660, t);
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(0.12, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    oscillator.connect(gain); gain.connect(c.destination); oscillator.start(t); oscillator.stop(t + 0.2);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  } catch {}
}

/* ═══════════════════════════════════════════════════════════════════════════
   Notifications, title, favicon
   ═══════════════════════════════════════════════════════════════════════════ */
function notify(b, line) {
  playNotificationTone();
  const isPriv = b.lv.type === 'private';
  const who = stripAnsi(line.prefix).replace(/^[~&@%+]/, '').trim();
  const title = isPriv ? who : `${who} in ${b.short_name || b.name}`;
  // While you're using the app, a clickable in-app toast is enough; system
  // notifications are for when the app is in the background.
  if (document.visibilityState === 'visible' && document.hasFocus()) {
    const t = toast(stripAnsi(line.message).slice(0, 140), { title, ms: 6000, onClick: () => activate(b.id) });
    t.dataset.buf = b.id;
    return;
  }
  if (!settings.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(title, { body: stripAnsi(line.message).slice(0, 240), tag: 'weave-' + b.id, icon: faviconData(true) });
    n.onclick = () => { window.focus(); activate(b.id); n.close(); };
    n.onclose = () => { if (liveNotes.get(b.id) === n) liveNotes.delete(b.id); };
    liveNotes.set(b.id, n);   // one per buffer: the tag replaces the previous one
  } catch {}
}
// Notifications are dismissed once you open their buffer (or mute it).
const liveNotes = new Map();
function closeNotifications(b) {
  const n = liveNotes.get(b.id);
  if (n) { liveNotes.delete(b.id); try { n.close(); } catch {} }
  $$(`#toasts .toast[data-buf="${CSS.escape(b.id)}"]`).forEach(t => t.remove());
}
function totalMentions() { let n = 0; for (const b of S.buffers.values()) n += b.mentions; return n; }
function titleText() {
  const m = totalMentions();
  const b = activeBuf();
  return (m ? `(${m}) ` : '') + (b ? `${b.short_name || b.name} · ` : '') + 'Weave';
}
function updateTitle() { document.title = titleText(); updateFavicon(); }
function faviconData(alert) {
  const accent = cssVar('--accent') || ACCENTS.indigo;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${LOGO_SVG.replace('var(--accent)', accent)}` +
    (alert ? '<circle cx="26" cy="6" r="5.5" fill="#f2555a" stroke="#fff" stroke-width="1.5"/>' : '') + '</svg>';
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}
let lastFavicon = '';
function updateFavicon() {
  const href = faviconData(totalMentions() > 0);
  if (href !== lastFavicon) { $('#favicon').href = href; lastFavicon = href; }
}
