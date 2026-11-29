'use strict';

const IRC_TOOLS = { operators: new Map(), whois: new Map(), sequence: 0 };
const ircServer = b => b?.lv.plugin === 'irc' ? b.lv.server : null;
const ircFold = value => String(value).toLowerCase().replace(/[\[\]\\^]/g, c => ({ '[': '{', ']': '}', '\\': '|', '^': '~' }[c]));

function renderOperatorControl() {
  const button = $('#btnModeration');
  if (button) button.hidden = !S.connected || IRC_TOOLS.operators.get(ircServer(activeBuf()))?.oper !== true;
}

function resetIrcTools() {
  IRC_TOOLS.operators.clear();
  for (const query of IRC_TOOLS.whois.values()) clearTimeout(query.timer);
  IRC_TOOLS.whois.clear();
  $('#moderationDlg')?.close();
  renderOperatorControl();
}

async function readOperatorStatus(b = activeBuf()) {
  const server = ircServer(b);
  if (!server || !S.connected) return null;
  const source = [...S.buffers.values()].find(buffer => ircServer(buffer) === server && buffer.lv.type === 'server');
  if (!source) { IRC_TOOLS.operators.delete(server); renderOperatorControl(); return null; }
  const previous = IRC_TOOLS.operators.get(server);
  if (previous?.pending) return previous.pending;
  const state = { oper: previous?.oper ?? null, modes: previous?.modes || '' }, ws = S.ws;
  IRC_TOOLS.operators.set(server, state);
  state.pending = (async () => {
    try {
      const token = 'oper' + (++IRC_TOOLS.sequence);
      const pointer = '${info:irc_ptr_server,${server}}';
      const expression = '${irc_server[' + pointer + '].is_connected}:${irc_server[' + pointer + '].nick_modes}';
      await request('POST', '/api/input', { buffer_name: source.name,
        command: '/eval /buffer set localvar_set_weave_oper_state ' + token + ':' + expression });
      await new Promise(resolve => setTimeout(resolve, 60));
      const response = await request('GET', `/api/buffers/${source.id}?lines=0&nicks=false`);
      if (ws !== S.ws || !S.connected || IRC_TOOLS.operators.get(server) !== state || S.buffers.get(source.id) !== source) {
        if (IRC_TOOLS.operators.get(server) === state) state.oper = null;
        return null;
      }
      const value = response.body?.local_variables?.weave_oper_state;
      const match = typeof value === 'string' && value.match(new RegExp('^' + token + ':([01]):([A-Za-z]*)$'));
      if (!match) throw new Error('Operator status unavailable');
      state.modes = match[2];
      state.oper = match[1] === '1' && state.modes.includes('o');
      return state;
    } catch {
      state.oper = null;
      return null;
    } finally {
      state.pending = null;
      renderOperatorControl();
    }
  })();
  return state.pending;
}

function refreshIrcTools() {
  if (S.connected && !document.hidden) readOperatorStatus();
}

function trackWhois(b, command) {
  if (!ircServer(b) || !/^\/whois(?:\s|$)/i.test(command)) return [];
  const parts = command.trim().split(/\s+/);
  const names = parts.length > 1 ? parts.at(-1).split(',') : [b.lv.type === 'private' ? b.lv.channel || b.short_name : b.lv.nick];
  const created = [];
  for (const nick of names) {
    if (!nick || /[\s:*?]/.test(nick)) continue;
    const key = ircServer(b) + ':' + ircFold(nick);
    const previous = IRC_TOOLS.whois.get(key);
    if (previous) { clearTimeout(previous.timer); previous.complete = true; updateWhoisResults(previous.buffer); }
    const result = { id: 'whois' + (++IRC_TOOLS.sequence), key, nick, server: ircServer(b), buffer: b, lines: [], complete: false };
    b.whoisResults ||= [];
    b.whoisResults.push(result);
    b.whoisResults = b.whoisResults.slice(-4);
    IRC_TOOLS.whois.set(key, result);
    result.timer = setTimeout(() => {
      if (IRC_TOOLS.whois.get(key) === result) IRC_TOOLS.whois.delete(key);
      result.complete = true;
      if (!result.lines.length) result.error = 'No WHOIS replies received.';
      updateWhoisResults(b);
    }, 30000);
    created.push(result);
  }
  if (created.length) updateWhoisResults(b);
  return created;
}

function cancelWhois(queries) {
  for (const result of queries) {
    clearTimeout(result.timer);
    if (IRC_TOOLS.whois.get(result.key) === result) IRC_TOOLS.whois.delete(result.key);
    result.complete = true;
    result.error = 'The WHOIS request could not be sent.';
    updateWhoisResults(result.buffer);
  }
}

const WHOIS_NUMERICS = new Set(['223', '264', '275', '276', '301', '307', '310', '311', '312', '313', '317', '318', '319', '320', '326', '327', '330', '335', '337', '338', '339', '343', '344', '350', '378', '379', '401', '402', '671']);
function receiveWhois(source, line) {
  if (!ircServer(source)) return;
  const numeric = (line.tags || []).find(tag => /^irc_\d{3}$/.test(tag))?.slice(4);
  if (!WHOIS_NUMERICS.has(numeric)) return;
  const text = stripAnsi(line.message);
  const nick = text.match(/^\[([^\]]+)\]/)?.[1] ||
    (['401', '402'].includes(numeric) ? text.match(/^([^\s:]+):/)?.[1] : null);
  if (!nick) return;
  const result = IRC_TOOLS.whois.get(ircServer(source) + ':' + ircFold(nick));
  if (!result || S.buffers.get(result.buffer.id) !== result.buffer) return;
  if (source === result.buffer) result.inline = true; // WeeChat already routed this reply here.
  if (result.lines.length < 80) result.lines.push(line);
  if (numeric === '318' || numeric === '401' || numeric === '402') {
    result.complete = true; clearTimeout(result.timer); IRC_TOOLS.whois.delete(result.key);
  }
  updateWhoisResults(result.buffer);
}

function whoisResultsHtml(b) {
  const results = (b.whoisResults || []).filter(result => !result.inline);
  if (!results.length) return '';
  return '<div class="whois-results">' + results.map(result =>
    `<section class="whois-result"><div class="whois-heading"><b>WHOIS ${esc(result.nick)}</b><small>${esc(result.server)}</small>` +
    `<button type="button" class="icon-btn" data-whois-close="${result.id}" aria-label="Dismiss WHOIS for ${esc(result.nick)}">${ico('x')}</button></div>` +
    result.lines.map(line => `<div class="whois-line">${renderAnsi(line.message)}</div>`).join('') +
    (result.error ? `<div class="muted">${esc(result.error)}</div>` : !result.complete ? '<div class="muted">Waiting for WHOIS replies…</div>' : '') +
    '</section>').join('') + '</div>';
}

function updateWhoisResults(b) {
  if (b.id !== S.active) return;
  if (!b.lines.length && !b.whoisResults?.length) { renderMessages(); return; }
  const anchor = captureScrollAnchor(), pinned = S.pinned;
  $('#msgs .whois-results')?.remove();
  if (b.whoisResults?.length) $('#msgs .buf-empty')?.remove();
  $('#msgs').insertAdjacentHTML('beforeend', whoisResultsHtml(b));
  if (pinned) scrollToBottom(); else restoreScrollAnchor(anchor);
}

function moderationFields() {
  const action = $('#modAction').value;
  $('#modDurationField').hidden = action !== 'gline';
  $('#modReasonField').hidden = action === 'whois' || action === 'ungline';
  $('#modTargetLabel').textContent = action === 'gline' || action === 'ungline' ? 'User@host mask' : 'Nickname';
  $('#modTarget').placeholder = action === 'gline' || action === 'ungline' ? '*@host.example' : 'nickname';
  $('#modPreview').hidden = true; $('#modSubmit').textContent = 'Review command';
}

async function openModeration(nick = '') {
  const b = activeBuf(), state = await readOperatorStatus(b);
  if (!state?.oper || !ircServer(b)) return;
  const dialog = $('#moderationDlg');
  dialog.dataset.buffer = b.id;
  $('#modNetwork').textContent = `${ircServer(b)} · user modes +${state.modes}`;
  $('#modTarget').value = nick;
  $('#modReason').value = '';
  $('#modAction').value = 'whois';
  $('#modError').hidden = true;
  moderationFields();
  dialog.showModal(); overlayOpened(); $('#modTarget').focus();
}

function moderationCommand(action, target, duration, reason) {
  if (!target || /[\s\r\n\0:,]/.test(target)) throw new Error('Enter one nickname or user@host mask.');
  if (['gline', 'ungline'].includes(action) && !/^[^@]+@[^@]+$/.test(target)) throw new Error('Enter an explicit user@host mask.');
  if (['whois', 'kill'].includes(action) && /[@*?]/.test(target)) throw new Error('Enter one nickname.');
  if (action === 'whois') return '/whois ' + target;
  if (action === 'ungline') return '/quote GLINE -' + target;
  if (!reason || /[\r\n\0]/.test(reason)) throw new Error('Enter a single-line reason.');
  if (action === 'kill') return `/quote KILL ${target} :${reason}`;
  if (action === 'gline' && /^[1-9]\d*[smhdw]$/.test(duration)) return `/quote GLINE ${target} ${duration} :${reason}`;
  throw new Error('Use a duration such as 30m, 1h or 1d.');
}

function initIrcTools() {
  $('#btnModeration').addEventListener('click', () => openModeration());
  $('#moderationDlg [data-close]').addEventListener('click', () => $('#moderationDlg').close());
  $('#moderationDlg').addEventListener('close', overlaysClosed);
  $('#modAction').addEventListener('change', moderationFields);
  $('#moderationForm').addEventListener('input', moderationFieldsPreviewReset);
  function moderationFieldsPreviewReset() { $('#modPreview').hidden = true; $('#modSubmit').textContent = 'Review command'; }
  $('#moderationForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#modSubmit'), error = $('#modError'), preview = $('#modPreview');
    const controls = $$('#moderationForm input, #moderationForm select');
    controls.forEach(control => { control.disabled = true; });
    button.disabled = true; error.hidden = true;
    try {
      const b = S.buffers.get($('#moderationDlg').dataset.buffer), ws = S.ws;
      if (!b || !ircServer(b)) throw new Error('This network buffer is no longer available.');
      const command = moderationCommand($('#modAction').value, $('#modTarget').value.trim(), $('#modDuration').value.trim(), $('#modReason').value.trim());
      const state = await readOperatorStatus(b);
      if (!$('#moderationDlg').open) return;
      if (!state?.oper || ws !== S.ws || !S.connected) throw new Error('IRC operator status is no longer available on this network.');
      if ($('#modAction').value !== 'whois' && (preview.hidden || preview.textContent !== command)) {
        preview.textContent = command; preview.hidden = false; button.textContent = 'Confirm and send'; return;
      }
      if ($('#modAction').value === 'whois') await sendInput(b, command);
      else await request('POST', '/api/input', { buffer_name: b.name, command });
      $('#moderationDlg').close();
      if ($('#modAction').value !== 'whois') toast('Moderation command submitted to ' + ircServer(b));
    } catch (failure) { error.textContent = failure.message; error.hidden = false; }
    finally { button.disabled = false; controls.forEach(control => { control.disabled = false; }); }
  });
  $('#msgs').addEventListener('click', event => {
    const close = event.target.closest('[data-whois-close]');
    if (!close) return;
    const b = activeBuf();
    b.whoisResults = b.whoisResults.filter(result => {
      if (result.id !== close.dataset.whoisClose) return true;
      clearTimeout(result.timer);
      if (IRC_TOOLS.whois.get(result.key) === result) IRC_TOOLS.whois.delete(result.key);
      return false;
    });
    updateWhoisResults(b);
  });
  setInterval(refreshIrcTools, 15000);
  document.addEventListener('visibilitychange', refreshIrcTools);
}
