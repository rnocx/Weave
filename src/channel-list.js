/* ─── IRC channel lists: each free-content buffer belongs to one network. ─── */
function isChannelList(b) { return b?.type === 'free' && b.lv.plugin === 'irc' && b.lv.type === 'list' && !!b.lv.server; }
function channelListRow(line) {
  // WeeChat renders channel name, user count, then topic. Never interpret
  // topic text as a command, or assume a translated title is machine data.
  const text = stripAnsi(line?.message || '');
  const m = text.match(/^([^\s,;\\\x00-\x1f\x7f]+)\s+(\d+)(?:\s|$)/);
  return m && !/^[-/]/.test(m[1]) ? { name: m[1], users: Number(m[2]), text } : null;
}
function selectedChannelLine(b) {
  return b.lines.find(l => l.y === b.channelSelY && channelListRow(l));
}
function renderChannelListBar() {
  const b = activeBuf(), bar = $('#channelListBar');
  bar.hidden = !isChannelList(b);
  if (bar.hidden) return;
  const row = channelListRow(selectedChannelLine(b));
  const count = b.lines.filter(channelListRow).length;
  $('#channelListSelection').textContent = `${b.lv.server} · ` + (b.channelBusy ? 'Working…' : row ?
    `${row.name} · ${row.users} users` : count ? 'Select a channel' : 'No channels listed · refresh or reset the filter');
  for (const button of $$('[data-channel-action]', bar)) {
    const needsSelection = ['join', 'previous', 'next'].includes(button.dataset.channelAction);
    button.disabled = !S.connected || !!b.channelBusy || (needsSelection && (button.dataset.channelAction === 'join' ? !row : !count));
  }
  for (const element of $$('.row.free[role=button]', $('#msgs'))) {
    const selected = !!row && +element.dataset.y === b.channelSelY;
    element.classList.toggle('channel-sel', selected);
    element.setAttribute('aria-pressed', String(selected));
  }
}
function revealChannelSelection(b) {
  const box = $('#msgs');
  if (!b.channelBusy) {
    const selected = $$('.row.free[role=button]', box).filter(row => row.firstElementChild?.style.background);
    if (selected.length === 1) b.channelSelY = +selected[0].dataset.y;
    if (!selectedChannelLine(b)) b.channelSelY = null;
  }
  renderChannelListBar();
  const selected = $('.channel-sel', box);
  if (selected) {
    const rr = selected.getBoundingClientRect(), br = box.getBoundingClientRect();
    if (rr.top < br.top || rr.bottom > br.bottom) selected.scrollIntoView({ block: 'nearest' });
  }
}
async function openChannelList(network) {
  if (!S.connected || !network?.lv.server) return;
  const server = network.lv.server;
  const existing = [...S.buffers.values()].find(b => isChannelList(b) && b.lv.server === server);
  if (existing) { activate(existing.id); return; }
  const intent = { server, from: S.active, ws: S.ws, until: Date.now() + 15000 };
  S.channelListIntent = intent;
  try {
    // The buffer context identifies the network without quoting a server name
    // into a command or relying on WeeChat's currently displayed buffer.
    await request('POST', '/api/input', { buffer_name: network.name, command: '/list' });
  } catch (e) {
    if (S.channelListIntent === intent) S.channelListIntent = null;
    toast(e.message || 'Could not open the channel list', { error: true });
  }
}
function maybeOpenChannelList(b) {
  const intent = S.channelListIntent;
  if (!intent || !isChannelList(b) || b.lv.server !== intent.server) return false;
  S.channelListIntent = null;
  if (intent.ws !== S.ws || Date.now() > intent.until || S.active !== intent.from) return false;
  activate(b.id);
  return true;
}
async function readChannelList(b, ws) {
  const r = await request('GET', `/api/buffers/${b.id}?lines=1&nicks=false&colors=ansi`);
  if (!S.connected || ws !== S.ws || S.buffers.get(b.id) !== b || !isChannelList(b)) throw new Error('Channel list is no longer available');
  if (!Array.isArray(r.body?.lines)) throw new Error('Could not read the channel list');
  updateBufferFields(b, r.body);
  b.lines = r.body.lines;
  if (S.active === b.id) { renderHeader(); renderMessages(); }
}
async function runChannelListCommand(b, command, target = null) {
  if (!isChannelList(b) || !S.connected || b.channelBusy) return;
  const ws = S.ws, server = b.lv.server;
  const selectionOnly = /^\/list -go (?:\d+|end)$/.test(command || '');
  b.channelBusy = true;
  renderChannelListBar();
  try {
    if (target) {
      // Check the server snapshot before acting: filtering, sorting, refresh,
      // or another client can replace a row while the user is selecting it.
      await readChannelList(b, ws);
      const current = channelListRow(b.lines.find(l => l.y === target.y));
      if (b.lv.server !== server || current?.text !== target.text || S.active !== b.id) {
        b.channelSelY = null;
        throw new Error('The channel list changed. Select the channel again before joining.');
      }
      // Join the verified name in this list buffer's network context. This
      // also avoids acting on a selection moved by another relay client.
      command = '/join ' + current.name;
      noteSwitchIntent(b, command);
    }
    if (!S.connected || ws !== S.ws || S.buffers.get(b.id) !== b) throw new Error('Channel list is no longer available');
    await request('POST', '/api/input', { buffer_name: b.name, command });
    // Selection redraws only the affected rows through sync. Avoid fetching
    // a large network's entire list on every click or arrow key.
    if (!target && !selectionOnly) await readChannelList(b, ws);
  } catch (e) {
    if (target && S.pendingSwitch?.server === server && S.pendingSwitch?.name === target.name.toLowerCase()) S.pendingSwitch = null;
    toast(e.message || 'Channel list command failed', { error: true });
  } finally {
    b.channelBusy = false;
    if (S.active === b.id) {
      if (selectionOnly) renderChannelListBar();
      else revealChannelSelection(b);
    }
  }
}
function channelListClick(b, y) {
  if (!isChannelList(b) || b.channelBusy || !S.connected || !channelListRow(b.lines.find(l => l.y === y))) return;
  b.channelSelY = y;
  runChannelListCommand(b, `/list -go ${y}`);
}
function channelListAction(action) {
  const b = activeBuf();
  if (!isChannelList(b) || !S.connected || b.channelBusy) return;
  if (action === 'join') {
    const line = selectedChannelLine(b), row = channelListRow(line);
    if (row) runChannelListCommand(b, null, { y: line.y, ...row });
    return;
  }
  if (action === 'previous' || action === 'next') {
    const rows = b.lines.filter(channelListRow).sort((a, b) => a.y - b.y);
    if (!rows.length) return;
    const index = rows.findIndex(l => l.y === b.channelSelY);
    const next = index < 0 ? 0 : clamp(index + (action === 'next' ? 1 : -1), 0, rows.length - 1);
    channelListClick(b, rows[next].y);
    return;
  }
  const commands = { refresh: '$', reset: '*', name: 's:name2', users: 's:-users,name2' };
  if (Object.hasOwn(commands, action)) {
    b.channelSelY = null;
    runChannelListCommand(b, commands[action]);
  }
}
