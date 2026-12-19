/* ═══════════════════════════════════════════════════════════════════════════
   Tool buffers (fset, script…) — WeeChat sends each buffer's own key map
   (e.g. fset: up → "/fset -up", meta-space → "/fset -toggle"); key presses
   are translated to WeeChat key names and run the bound command. fset also
   gets click-to-select, click-again-to-edit and a toolbar.
   ═══════════════════════════════════════════════════════════════════════════ */
const WEECHAT_KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Home: 'home', End: 'end',
  PageUp: 'pgup', PageDown: 'pgdn', Enter: 'return', Tab: 'tab', Backspace: 'backspace', Delete: 'delete', Insert: 'insert', Escape: 'escape' };

// Browser key event → WeeChat key name ("meta-space", "ctrl-l", "shift-down", "f11"…).
function weechatKeyName(e) {
  let base;
  if (WEECHAT_KEYS[e.key]) base = WEECHAT_KEYS[e.key];
  else if (/^F\d{1,2}$/.test(e.key)) base = e.key.toLowerCase();
  // Symbols: the character the layout produces (on a Swedish keyboard "+" is
  // where US has "-"), so Alt++ really means +.
  else if (e.key === '+' || e.key === '-' || e.key === '=') base = e.key;
  else if (e.key === ',') base = 'comma';
  else if (e.key === ' ' || e.code === 'Space') base = 'space';
  // Letters and digits by key position: stays right when macOS's Option key
  // turns Alt+F into "ƒ".
  else if (/^Key[A-Z]$/.test(e.code)) base = e.code.slice(3).toLowerCase();
  else if (/^Digit\d$/.test(e.code)) base = e.code.slice(5);
  // Fallbacks for Option-modified symbols on a US layout.
  else if (e.code === 'NumpadAdd' || (e.code === 'Equal' && e.shiftKey)) base = '+';
  else if (e.code === 'Minus' || e.code === 'NumpadSubtract') base = '-';
  else if (e.code === 'Equal') base = '=';
  else if (e.code === 'Comma') base = 'comma';
  else if (e.key.length === 1) base = e.key.toLowerCase();
  else return null;
  const printable = base.length === 1 || base === 'comma' || base === 'space';
  return (e.altKey ? 'meta-' : '') + (e.ctrlKey ? 'ctrl-' : '') + (e.shiftKey && !printable ? 'shift-' : '') + base;
}

// Run a key's bound command in the active tool buffer. Returns true if handled.
function handleBufferKey(e) {
  const b = activeBuf();
  if (!b || b.type !== 'free' || !b.keys?.length || !S.connected || e.metaKey) return false;
  const name = weechatKeyName(e);
  if (!name) return false;
  const inp = $('#input');
  const typing = document.activeElement === inp && inp.value.trim() !== '';
  // Unmodified keys belong to the text box (typing filters fset), except
  // navigation keys while the box is empty.
  if (!e.altKey && !e.ctrlKey && (typing || !/^(shift-)?(up|down|left|right|pgup|pgdn|home|end|f\d+)$/.test(name))) return false;
  const seq = S.keySeq && Date.now() - S.keySeq.at < 1500 ? S.keySeq.name + ',' + name : name;
  const hit = b.keys.find(k => k.key === seq);
  if (hit) {
    e.preventDefault(); S.keySeq = null;
    if (isScriptBuffer(b)) {
      const action = hit.command.match(/^\/script (show|load|unload|reload|toggleautoload|hold|install|remove|-up|-down)$/)?.[1];
      if (action) scriptAction(action);
      else runScriptCommand(b, splitCommands(hit.command));
    } else if (isChannelList(b)) {
      const action = { '/list -join': 'join', '/list -up': 'previous', '/list -down': 'next' }[hit.command];
      if (action) channelListAction(action);
      else runChannelListCommand(b, hit.command);
    } else runBufferCommand(b, hit.command);
    return true;
  }
  if (b.keys.some(k => k.key.startsWith(seq + ','))) { e.preventDefault(); S.keySeq = { name: seq, at: Date.now() }; return true; }
  S.keySeq = null;
  return false;
}

// WeeChat runs "a; b" as two commands (a literal ";" is written "\;");
// the relay API takes them one at a time.
function splitCommands(cmd) {
  const out = [];
  let cur = '';
  for (let i = 0; i < cmd.length; i++) {
    if (cmd[i] === '\\' && cmd[i + 1] === ';') { cur += ';'; i++; }
    else if (cmd[i] === ';') { out.push(cur); cur = ''; }
    else cur += cmd[i];
  }
  out.push(cur);
  return out.map(c => c.trim()).filter(Boolean);
}

async function runBufferCommand(b, command) {
  for (const c of splitCommands(command)) await sendInput(b, c);
  await pullWeeChatInput(b);
}

// Actions like fset's "edit" put a command into WeeChat's input line
// (e.g. /set relay.network.allowed_ips ""): move it into Weave's message box,
// cursor where WeeChat put it, and clear WeeChat's copy.
async function pullWeeChatInput(b) {
  if (!S.connected) return;
  let body;
  try { body = (await request('GET', `/api/buffers/${b.id}?lines=0`)).body; } catch { return; }
  const text = body?.input || '';
  if (!text || S.active !== b.id) return;
  const inp = $('#input');
  inp.value = text;
  const pos = Math.min(body.input_position ?? text.length, text.length);
  inp.focus();
  inp.setSelectionRange(pos, pos);
  autosize(); updateSendBtn();
  sendInput(b, '/input delete_line');
}

// fset draws its selected line with a background colour: find it, highlight
// the whole row and keep it in view.
function revealFreeSelection() {
  const b = activeBuf();
  if (isScriptBuffer(b)) { revealScriptSelection(b); return; }
  if (isChannelList(b)) { revealChannelSelection(b); return; }
  if (b?.lv.plugin !== 'fset') return;
  const box = $('#msgs');
  box.querySelectorAll('.fset-sel').forEach(r => r.classList.remove('fset-sel'));
  let sel = null;
  for (const r of box.querySelectorAll('.row.free')) {
    const first = r.firstElementChild;
    if (first && first.style.background) { sel = r; break; }
  }
  if (!sel) return;
  sel.classList.add('fset-sel');
  S.fsetSelY = +sel.dataset.y;
  box.classList.add('measuring');
  const rr = sel.getBoundingClientRect(), br = box.getBoundingClientRect();
  if (rr.top < br.top || rr.bottom > br.bottom) sel.scrollIntoView({ block: 'nearest' });
  box.classList.remove('measuring');
}

// fset line → option index (the "Details" layout uses several lines per option).
function fsetOptionIndex(b, y) {
  const m = stripAnsi(b.title || '').match(/(\d+)\/(\d+)/);
  const total = m ? +m[2] : 0;
  const per = total ? Math.max(1, Math.round(b.lines.length / total)) : 1;
  return Math.floor(y / per);
}

function fsetClick(b, y, edit = false) {
  const idx = fsetOptionIndex(b, y);
  const selIdx = S.fsetSelY != null ? fsetOptionIndex(b, S.fsetSelY) : -1;
  if (edit || idx === selIdx) { runBufferCommand(b, idx === selIdx ? '/fset -set' : `/fset -go ${idx}; /fset -set`); return; }
  S.fsetSelY = y;   // optimistic: a second click edits even before WeeChat redraws
  runBufferCommand(b, `/fset -go ${idx}`);
}

// The title's displayed/total count distinguishes the list from details in
// every locale. Columns are configurable, so don't parse filenames or status.
function isScriptBuffer(b) { return b?.type === 'free' && b.lv.plugin === 'script' && b.lv.type === 'script'; }
function scriptListCount(b) {
  const m = stripAnsi(b.title || '').match(/(?:^|\D)(\d+)\/(\d+)(?:\D|$)/);
  return m ? Number(m[1]) : null;
}
function selectedScriptLine(b) {
  const count = scriptListCount(b);
  return count != null && Number.isInteger(b.scriptSelY) && b.scriptSelY >= 0 && b.scriptSelY < count
    ? b.lines.find(l => l.y === b.scriptSelY) : null;
}
function renderScriptBar() {
  const b = activeBuf(), bar = $('#scriptBar');
  bar.hidden = !isScriptBuffer(b);
  if (bar.hidden) return;
  const count = scriptListCount(b), line = selectedScriptLine(b);
  $('#scriptSelection').textContent = b.scriptBusy ? 'Working…' : count == null ? 'Script details' :
    count === 0 ? 'No matching scripts' : line ? `Script ${b.scriptSelY + 1} of ${count}` : 'Select a script';
  for (const btn of $$('[data-script-action]', bar)) {
    const action = btn.dataset.scriptAction;
    const global = action === 'update' || action === 'enable';
    const navigation = action === '-up' || action === '-down';
    btn.disabled = !S.connected || !!b.scriptBusy || (!global &&
      (count == null ? action !== 'show' : action === 'reset' ? false : navigation ? count === 0 : !line));
    if (action === 'show') btn.textContent = count == null ? 'Back to list' : 'Details';
  }
  for (const row of $$('.row.free[role=button]', $('#msgs'))) {
    const selected = !!line && +row.dataset.y === b.scriptSelY;
    row.classList.toggle('script-sel', selected);
    row.setAttribute('aria-pressed', String(selected));
  }
}
function revealScriptSelection(b) {
  const box = $('#msgs');
  if (scriptListCount(b) == null) b.scriptSelY = null;
  else if (!b.scriptBusy) {
    const selected = $$('.row.free[role=button]', box).filter(r => r.firstElementChild?.style.background);
    // Custom colours can hide the selected background or give every row one.
    // When the background doesn't identify one row, use an explicit selection.
    if (selected.length === 1) b.scriptSelY = +selected[0].dataset.y;
    if (!selectedScriptLine(b)) b.scriptSelY = null;
  }
  renderScriptBar();
  const sel = $('.script-sel', box);
  if (sel) {
    const rr = sel.getBoundingClientRect(), br = box.getBoundingClientRect();
    if (rr.top < br.top || rr.bottom > br.bottom) sel.scrollIntoView({ block: 'nearest' });
  }
}
async function runScriptCommand(b, commands, target = null) {
  if (!isScriptBuffer(b) || !S.connected || b.scriptBusy) return;
  b.scriptBusy = true;
  renderScriptBar();
  try {
    // Use request directly: sendInput reports but swallows errors. A failed
    // selection must stop the following action from acting on another script.
    for (const command of commands) {
      if (S.buffers.get(b.id) !== b || !S.connected) throw new Error('Script buffer is no longer available');
      if (target && (b.title !== target.title || !b.lines.some(l => l.y === target.y && stripAnsi(l.message) === target.message))) {
        throw new Error('The script list changed. Select the script again before continuing.');
      }
      await request('POST', '/api/input', { buffer_name: b.name, command });
    }
  } catch (e) { toast(e.message || 'Script command failed', { error: true }); }
  finally { b.scriptBusy = false; renderScriptBar(); }
}
function scriptClick(b, y) {
  if (b.scriptBusy || scriptListCount(b) == null || !b.lines.some(l => l.y === y) || y < 0 || y >= scriptListCount(b)) return;
  b.scriptSelY = y;
  runScriptCommand(b, [`/script -go ${y}`]);
}
let scriptConfirmation = null;
function scriptAction(action) {
  const b = activeBuf();
  if (!isScriptBuffer(b) || !S.connected || b.scriptBusy) return;
  const count = scriptListCount(b), line = selectedScriptLine(b);
  if (action === 'enable' || ((action === 'install' || action === 'remove') && line)) {
    scriptConfirmation = { b, action, y: line?.y, message: line?.message, title: b.title };
    const enable = action === 'enable', remove = action === 'remove';
    $('#scriptConfirmTitle').textContent = enable ? 'Enable script downloads?' : remove ? 'Remove selected script?' : 'Install / update selected script?';
    $('#scriptConfirmText').textContent = enable
      ? 'Allow WeeChat to download the script catalogue and scripts from its configured repository. This setting applies to all clients.'
      : remove ? 'Unload this script and delete its file from your WeeChat server. Held scripts cannot be removed.'
      : 'Download the repository copy to your WeeChat server. This replaces the installed file, including local edits. A loaded script will reload. A new script may load immediately, depending on the server’s autoload setting.';
    $('#scriptConfirmRow').hidden = enable;
    $('#scriptConfirmRow').textContent = enable ? '' : stripAnsi(line.message);
    $('#scriptConfirmApply').textContent = enable ? 'Enable downloads' : remove ? 'Remove script' : 'Install / update';
    $('#scriptConfirmDlg').showModal(); overlayOpened();
    $('#scriptConfirmCancel').focus();
    return;
  }
  if (action === 'update') { runScriptCommand(b, ['/script update']); return; }
  if (action === 'show' && count == null) { runScriptCommand(b, ['/script show']); return; }
  if (count == null) return;
  if (action === 'reset') { b.scriptSelY = null; runScriptCommand(b, ['/script search *']); return; }
  if ((action === '-up' || action === '-down') && count) {
    if (line) scriptClick(b, clamp(line.y + (action === '-up' ? -1 : 1), 0, count - 1));
    else runScriptCommand(b, [`/script ${action}`]);
    return;
  }
  if (line && ['show', 'load', 'unload', 'reload', 'toggleautoload', 'hold'].includes(action)) {
    // Explicit indexes also avoid WeeChat's implicit quiet mode for actions
    // on its cursor, so refusals (held scripts, missing plugins) are reported.
    runScriptCommand(b, [`/script -go ${line.y}`, `/script ${action} ${line.y}`],
      { y: line.y, message: stripAnsi(line.message), title: b.title });
  }
}
function confirmScriptAction() {
  const c = scriptConfirmation;
  $('#scriptConfirmDlg').close();
  if (!c || activeBuf() !== c.b || S.buffers.get(c.b.id) !== c.b) return;
  if (c.action !== 'enable' && (c.b.title !== c.title || !c.b.lines.some(l => l.y === c.y && l.message === c.message))) {
    toast('The script list changed. Select the script again before continuing.', { error: true });
    return;
  }
  runScriptCommand(c.b, c.action === 'enable' ? ['/script enable'] : [`/script -go ${c.y}`, `/script ${c.action} ${c.y}`],
    c.action === 'enable' ? null : { y: c.y, message: stripAnsi(c.message), title: c.title });
}
