/* ═══════════════════════════════════════════════════════════════════════════
   Quick switcher
   ═══════════════════════════════════════════════════════════════════════════ */
let swItems = [], swSel = 0;
function openSwitcher() {
  if (!S.buffers.size) return;
  const d = $('#switcherDlg');
  $('#swInput').value = '';
  renderSwitcher();
  if (!d.open) { d.showModal(); overlayOpened(); }
  $('#swInput').focus();
}
function fuzzyScore(q, s) {
  s = s.toLowerCase();
  if (!q) return 1;
  if (s.startsWith(q)) return 100 - s.length / 100;
  const i = s.indexOf(q);
  if (i >= 0) return 60 - i;
  let qi = 0, score = 0, lastHit = -2;
  for (let k = 0; k < s.length && qi < q.length; k++) {
    if (s[k] === q[qi]) { score += lastHit === k - 1 ? 3 : 1; lastHit = k; qi++; }
  }
  return qi === q.length ? score : -1;
}
function renderSwitcher() {
  const q = $('#swInput').value.trim().toLowerCase().replace(/^#/, '');
  const all = [...S.buffers.values()].filter(b => !b.hidden);
  swItems = all.map(b => {
    const label = bufLabel(b);
    const sc = Math.max(fuzzyScore(q, label), fuzzyScore(q, b.name) - 5);
    return { b, sc: sc + (q ? 0 : 0) + (b.mentions ? 20 : b.unread ? 10 : 0) };
  }).filter(x => x.sc >= 0)
    .sort((x, y) => (q ? y.sc - x.sc : 0) || (y.b.mentions - x.b.mentions) || ((y.b.unread > 0) - (x.b.unread > 0)) || x.b.number - y.b.number)
    .slice(0, 50).map(x => x.b);
  swSel = 0;
  paintSwitcher();
}
function paintSwitcher() {
  const list = $('#swList');
  if (!swItems.length) { list.innerHTML = '<div class="sw-empty">No matching buffers</div>'; return; }
  list.innerHTML = swItems.map((b, i) =>
    `<button class="sw-item${i === swSel ? ' sel' : ''}" type="button" data-i="${i}" role="option"><span class="b-ico">${bufIcon(b)}</span>` +
    `<span class="b-name">${esc(bufLabel(b))}</span><small>${esc(b.lv.server || b.lv.plugin || '')}</small>${badgeHtml(b)}</button>`).join('');
  list.children[swSel]?.scrollIntoView({ block: 'nearest' });
}
function pickSwitcher(i) {
  const b = swItems[i];
  $('#switcherDlg').close();
  if (b) activate(b.id);
}

/* ═══════════════════════════════════════════════════════════════════════════
   Command palette (#31)
   ═══════════════════════════════════════════════════════════════════════════ */
// Help for WeeChat's built-in commands: [plugin, description, arguments],
// taken from WeeChat 4.9's own /help. The relay only gives command names
// (via completion), so scripts and aliases are listed without a description.
const CMD_HELP = {
  action: ["irc", "Send a CTCP action to a nick or channel", "[-server <server>] <target>[,<target>...] <text>"],
  admin: ["irc", "Find information about the administrator of the server", "[<target>]"],
  allbuf: ["weechat", "Execute a command on all buffers", "<command>"],
  allchan: ["irc", "Execute a command on all channels of all connected servers", "[-current] [-parted|-all] [-exclude=<channel>[,<channel>...]] <command> || [-current] [-parted|-all] [-include=<channel>[,<channel>...]] <command>"],
  allpv: ["irc", "Execute a command on all private buffers of all connected servers", "[-current] [-exclude=<nick>[,<nick>...]] <command> || [-current] [-include=<nick>[,<nick>...]] <command>"],
  allserv: ["irc", "Execute a command on all connected servers", "[-exclude=<server>[,<server>...]] <command> || [-include=<server>[,<server>...]] <command>"],
  auth: ["irc", "Authenticate with SASL", "[<username> <password>]"],
  autojoin: ["irc", "Configure the \"autojoin\" server option", "add [<channel>...] || addraw <channel1>[,<channel2>...] [<key1>[,<key2>...]] || del [<channel>...] || apply || join || sort [buffer]"],
  away: ["weechat", "Set or remove away status", "[-all] [<message>]"],
  ban: ["irc", "Ban nicks or hosts", "[<channel>] [<nick>...]"],
  bar: ["weechat", "Manage bars", "list|listfull|listitems || add|addreplace <name> <type>[,<conditions>] <position> <size> <separator> <item1>[,<item2>...] || default \u2026"],
  buffer: ["weechat", "Manage buffers", "list || add [-free] [-switch] <name> || clear [<id>|<number>|<name>|-merged|-all [<id>|<number>|<name>...]] || move <number>|-|+ || swap \u2026"],
  buflist: ["buflist", "Bar item with list of buffers", "enable|disable|toggle || bar || refresh [<item>[,<item>...]]"],
  cap: ["irc", "Client capability negotiation", "ls || list || req|ack [<capability>...] || end"],
  charset: ["charset", "Change charset for current buffer", "decode|encode <charset> || reset"],
  color: ["weechat", "Define color aliases and display palette of colors", "alias <color> <name> || unalias <color> || reset || term2rgb <color> || rgb2term <rgb> [<limit>] || -o"],
  command: ["weechat", "Launch explicit WeeChat or plugin command", "[-buffer <name>] <plugin> <command> || -s <command>[;<command>...]"],
  connect: ["irc", "Connect to IRC server(s)", "[<server>...] [-<option>[=<value>]] [-no<option>] [-nojoin] [-switch] || -all|-auto|-open [-nojoin] [-switch]"],
  ctcp: ["irc", "Send a CTCP message (Client-To-Client Protocol)", "[-server <server>] <target>[,<target>...] <type> [<arguments>]"],
  cursor: ["weechat", "Free movement of cursor on screen to execute actions on specific areas of screen", "go chat|<bar> [top_left|top_right|bottom_left|bottom_right] || go <x>,<y> || move \u2026"],
  cycle: ["irc", "Leave and rejoin a channel", "[<channel>[,<channel>...]] [<message>]"],
  dcc: ["irc", "Start a DCC (passive file transfer or direct chat)", "chat <nick> || send <nick> <file>"],
  debug: ["weechat", "Debug functions", "list || set <plugin> <level> || dump [<plugin>] || hooks [<plugin_mask> [<hook_type>...]] || \u2026"],
  dehalfop: ["irc", "Remove channel half-operator status from nick(s)", "<nick>... || * -yes"],
  deop: ["irc", "Remove channel operator status from nick(s)", "<nick>... || * -yes"],
  devoice: ["irc", "Remove voice from nick(s)", "<nick>... || * -yes"],
  die: ["irc", "Shutdown the server", "[<target>]"],
  disconnect: ["irc", "Disconnect from one or all IRC servers", "[<server>|-all|-pending [<reason>]]"],
  eval: ["weechat", "Evaluate expression", "[-n|-s] [-e] [-d] <expression> || [-n] [-d [-d]] -c <expression1> <operator> <expression2>"],
  exec: ["exec", "Execute external commands", "-list || [-sh|-nosh] [-bg|-nobg] [-stdin|-nostdin] [-buffer <name>] [-l|-o|-oc|-n|-nf] [-oerr] [-cl|-nocl] [-sw|-nosw] [-ln|-noln] [-flush|-noflush] [-color \u2026"],
  fifo: ["fifo", "Fifo plugin configuration", "enable|disable|toggle"],
  filter: ["weechat", "Filter messages in buffers, to hide/show them according to tags or regex", "list || enable|disable|toggle [<name>|<mask>|@...] || add|addreplace <name> <buffer>[,<buffer>...] <tags> <regex> || rename <name> <new_name> || recreate \u2026"],
  fset: ["fset", "Fast set WeeChat and plugins options", "-bar|-refresh|-up|-down|-left|-right|-go|-toggle|-add|-reset|-unset|-set|-setnew|-append|-mark|-format|-export|<filter>"],
  halfop: ["irc", "Give channel half-operator status to nick(s)", "<nick>... || * -yes"],
  help: ["weechat", "Display help about commands and options", "-list|-listfull [<plugin>...] || <command> || <option>"],
  history: ["weechat", "Show buffer command history", "clear || <value>"],
  hotlist: ["weechat", "Manage hotlist", "add [low|message|private|highlight] || clear [<level>] || remove || restore [-all]"],
  ignore: ["irc", "Ignore nicks/hosts from servers or channels", "list || add|addreplace [re:]<nick> [<server> [<channel>]] || del <number>|-all"],
  info: ["irc", "Get information describing the server", "[<target>]"],
  input: ["weechat", "Functions for command line", "<action> [<arguments>]"],
  invite: ["irc", "Invite a nick on a channel", "<nick>... [<channel>]"],
  ison: ["irc", "Check if a nick is currently on IRC", "<nick>..."],
  item: ["weechat", "Manage custom bar items", "list || add|addreplace <name> \"<conditions>\" \"<content>\" || rename <name> <new_name> || refresh <name>|<mask>... || recreate <name> || del <name>|<mask>..."],
  join: ["irc", "Join a channel", "[-noswitch] [-server <server>] [<channel1>[,<channel2>...]] [<key1>[,<key2>...]]"],
  key: ["weechat", "Bind/unbind keys", "[list|listdefault|listdiff] [<context>] || bind <key> [<command> [<args>]] || bindctxt <context> <key> [<command> [<args>]] || unbind <key> || unbindctxt \u2026"],
  kick: ["irc", "Kick a user out of a channel", "[<channel>] <nick> [<reason>]"],
  kickban: ["irc", "Kick a user out of a channel and ban the host", "[<channel>] <nick> [<reason>]"],
  kill: ["irc", "Close client-server connection", "<nick> [<reason>]"],
  knock: ["irc", "Send a notice to an invitation-only channel, requesting an invite", "<channel> [<message>]"],
  layout: ["weechat", "Manage buffers/windows layouts", "store [<name>] [buffers|windows] || apply [<name>] [buffers|windows] || leave || del [<name>] [buffers|windows] || rename <name> <new_name>"],
  links: ["irc", "List all server names which are known by the server answering the query", "[[<target>] <server_mask>]"],
  list: ["irc", "List channels and their topics", "[-server <server>] [<channel>[,<channel>...]] [<target>] || [-server <server>] [-raw *|<regex>] || -up|-down [<number>] || -left|-right [<percent>] || -go \u2026"],
  logger: ["logger", "Logger plugin configuration", "list || set <level> || flush || disable"],
  lua: ["lua", "List/load/unload scripts", "list|listfull [<name>] || load [-q] <filename> || autoload || reload|unload [-q] [<name>] || eval [-o|-oc] <code> || version"],
  lusers: ["irc", "Get statistics about the size of the IRC network", "[<mask> [<target>]]"],
  map: ["irc", "Show a graphical map of the IRC network", ""],
  me: ["xfer", "Send a CTCP action to remote host", "<message>"],
  me: ["irc", "Send a CTCP action to the current channel", "<message>"],
  mode: ["irc", "Change channel or user mode", "[<channel>] [+|-]o|p|s|i|t|n|m|l|b|e|v|k [<arguments>] || <nick> [+|-]i|s|w|o"],
  motd: ["irc", "Get the \"Message Of The Day\"", "[<target>]"],
  mouse: ["weechat", "Mouse control", "enable|disable|toggle [<delay>]"],
  msg: ["irc", "Send message to a nick or channel", "[-server <server>] <target>[,<target>...] <text>"],
  mute: ["weechat", "Execute a command silently", "[-core|-current|-buffer <name>] <command>"],
  names: ["irc", "List nicks on channels", "[-count | -x] [<channel>[,<channel>...]]"],
  nick: ["irc", "Change current nick", "[-all] <nick>"],
  notice: ["irc", "Send notice message to user", "[-server <server>] <target> <text>"],
  notify: ["irc", "Add a notification for presence or away status of nicks on servers", "add|addreplace <nick> [<server> [-away]] || del <nick>|-all [<server>]"],
  op: ["irc", "Give channel operator status to nick(s)", "<nick>... || * -yes"],
  oper: ["irc", "Get operator privileges", "<user> <password>"],
  part: ["irc", "Leave a channel", "[<channel>[,<channel>...]] [<message>]"],
  perl: ["perl", "List/load/unload scripts", "list|listfull [<name>] || load [-q] <filename> || autoload || reload|unload [-q] [<name>] || eval [-o|-oc] <code> || version"],
  ping: ["irc", "Send a ping to server", "<target1> [<target2>]"],
  pipe: ["weechat", "Redirect command output to a buffer, a file or a hsignal", "[-buffer <name>|-file <filename>|-hsignal <name>] [-color strip|keep|ansi] [-concat <separator>] [-strip <chars>] [-skipempty] [-c] [-o] [-g] [-nl] <command>"],
  plugin: ["weechat", "List/load/unload plugins", "list [-o|-ol|-i|-il|<name>] || listfull [<name>] || load <filename> [<arguments>] || autoload [<arguments>] || reload [<name>|* [<arguments>]] || unload \u2026"],
  pong: ["irc", "Answer to a ping message", "<daemon> [<daemon2>]"],
  print: ["weechat", "Display text on a buffer", "[-buffer <id>|<number>|<name>] [-newbuffer <name>] [-free] [-switch] [-core|-current] [-y <line>] [-escape] [-date <date>] [-tags <tags>] \u2026"],
  proxy: ["weechat", "Manage proxies", "list || add|addreplace <name> <type> <address> <port> [<username> [<password>]] || del <name>|<mask>... || set <name> <option> <value>"],
  python: ["python", "List/load/unload scripts", "list|listfull [<name>] || load [-q] <filename> || autoload || reload|unload [-q] [<name>] || eval [-o|-oc] <code> || version"],
  query: ["irc", "Send a private message to a nick", "[-noswitch] [-server <server>] <nick>[,<nick>...] [<text>]"],
  quiet: ["irc", "Quiet nicks or hosts", "[<channel>] [<nick>...]"],
  quit: ["weechat", "Quit WeeChat", "[-yes] [<arguments>]"],
  quote: ["irc", "Send raw data to server without parsing", "[-server <server>] <data>"],
  reconnect: ["irc", "Reconnect to server(s)", "<server>... [-nojoin] [-switch] || -all [-nojoin] [-switch]"],
  rehash: ["irc", "Tell the server to reload its config file", "[<option>]"],
  relay: ["relay", "Relay control", "list|listfull|listrelay || add|addreplace <name> <port>|<path> || del|start|restart|stop <name> || raw || tlscertkey"],
  reload: ["weechat", "Reload configuration files from disk", "[<file>...]"],
  remote: ["relay", "Control of remote relay servers", "list|listfull [<name>] || add|addreplace <name> <url> [-<option>[=<value>]] || connect|reconnect|disconnect|del <name> || send <name> <json> || rename \u2026"],
  remove: ["irc", "Force a user to leave a channel", "[<channel>] <nick> [<reason>]"],
  repeat: ["weechat", "Execute a command several times", "[-interval <delay>[<unit>]] <count> <command>"],
  reset: ["weechat", "Reset config options", "<option> || -mask <option>"],
  restart: ["irc", "Tell the server to restart itself", "[<target>]"],
  rules: ["irc", "Request the server rules", ""],
  sajoin: ["irc", "Force a user to join channel(s)", "<nick> <channel>[,<channel>...]"],
  samode: ["irc", "Change mode on channel, without having operator status", "[<channel>] <mode>"],
  sanick: ["irc", "Force a user to use another nick", "<nick> <new_nick>"],
  sapart: ["irc", "Force a user to leave channel(s)", "<nick> <channel>[,<channel>...]"],
  saquit: ["irc", "Force a user to quit server with a reason", "<nick> <reason>"],
  save: ["weechat", "Save configuration files to disk", "[<file>...]"],
  script: ["script", "WeeChat script manager", "list|search|show|load|unload|reload|autoload|noautoload|install|remove|installremove|hold|update|upgrade"],
  secure: ["weechat", "Manage secured data (passwords or private data encrypted in file sec.conf)", "passphrase <passphrase>|-delete || decrypt <passphrase>|-discard || set <name> <value> || del <name>"],
  server: ["irc", "List, add or remove IRC servers", "list|listfull [-connected] [<name>] || add|addreplace <name> <hostname>[/<port>] [-<option>[=<value>]] [-no<option>] || copy|rename <name> <new_name> || \u2026"],
  service: ["irc", "Register a new service", "<nick> <reserved> <distribution> <type> <reserved> <info>"],
  servlist: ["irc", "List services currently connected to the network", "[<mask> [<type>]]"],
  set: ["weechat", "Set config options and environment variables", "[<option> [<value>]] || diff [<option>...] || env [<variable> [<value>]]"],
  setname: ["irc", "Set real name", "<realname>"],
  spell: ["spell", "Spell plugin configuration", "enable|disable|toggle || listdict || setdict -|<dict>[,<dict>...] || deldict || addword [<dict>] <word>"],
  squery: ["irc", "Deliver a message to a service", "<service> <text>"],
  squit: ["irc", "Disconnect server links", "<target> <comment>"],
  stats: ["irc", "Query statistics about server", "[<query> [<target>]]"],
  summon: ["irc", "Give users who are on a host running an IRC server a message asking them to please join IRC", "<user> [<target> [<channel>]]"],
  sys: ["weechat", "System actions", "get rlimit|rusage || malloc_trim [<size>] || suspend || waitpid <number>"],
  time: ["irc", "Query local time from server", "[<target>]"],
  toggle: ["weechat", "Toggle value of a config option", "<option> [<value>...]"],
  topic: ["irc", "Get/set channel topic", "[<channel>] [<topic>|-delete]"],
  trace: ["irc", "Find the route to specific server", "[<target>]"],
  trigger: ["trigger", "Manage triggers, the Swiss Army knife for WeeChat", "list [-o|-ol|-i|-il] || listfull || listdefault || add|addoff|addreplace <name> <hook> [\"<arguments>\" [\"<conditions>\" [\"<regex>\" [\"<command>\" \u2026"],
  unban: ["irc", "Unban nicks or hosts", "[<channel>] <nick>|<number>|<n1>-<n2>..."],
  unquiet: ["irc", "Unquiet nicks or hosts", "[<channel>] <nick>|<number>|<n1>-<n2>..."],
  unset: ["weechat", "Unset/reset config options", "<option> || -mask <option>"],
  upgrade: ["weechat", "Save WeeChat session and reload the WeeChat binary without disconnecting from servers", "[-yes] [<path_to_binary>|-save|-quit] || -o|-ol"],
  uptime: ["weechat", "Show WeeChat uptime", "[-o|-ol]"],
  userhost: ["irc", "Return a list of information about nicks", "<nick>..."],
  users: ["irc", "List of users logged into the server", "[<target>]"],
  version: ["weechat", "Show WeeChat version and compilation date", "[-o|-ol] [-v]"],
  version: ["irc", "Give the version info of nick or server (current or specified)", "[<target>|<nick>]"],
  voice: ["irc", "Give voice to nick(s)", "<nick>... || * -yes"],
  wait: ["weechat", "Schedule a command execution in future", "<number>[<unit>] <command>"],
  wallchops: ["irc", "Send a notice to channel ops", "[<channel>] <text>"],
  wallops: ["irc", "Send a message to all currently connected users who have set the \"w\" user mode for themselves", "<text>"],
  who: ["irc", "Generate a query which returns a list of information", "[<mask> [o]]"],
  whois: ["irc", "Query information about user(s)", "[<target>] [<nick>[,<nick>...]]"],
  whowas: ["irc", "Ask for information about a nick which no longer exists", "<nick>[,<nick>...] [<count> [<target>]]"],
  window: ["weechat", "Manage windows", "list || -1|+1|b#|up|down|left|right [-window <number>] || <number> || splith|splitv [-window <number>] [<pct>] || resize [-window <number>] [h|v][+|-]<pct> \u2026"],
  xfer: ["xfer", "Xfer control", "[list|listfull]"],
};
let palItems = [], palSel = 0;
async function openPalette() {
  if (!S.connected) return;
  const d = $('#paletteDlg');
  $('#palInput').value = '';
  if (!S.cmdNames) {
    S.cmdNames = Object.keys(CMD_HELP);
    const b = activeBuf();
    if (b) request('POST', '/api/completion', { buffer_name: b.name, command: '/', position: 1 })
      .then(r => { if (r.body?.list?.length) { S.cmdNames = r.body.list.map(c => c.replace(/^\//, '')); if (d.open) renderPalette(); } })
      .catch(() => {});
  }
  renderPalette();
  if (!d.open) { d.showModal(); overlayOpened(); }
  $('#palInput').focus();
}
function renderPalette() {
  const q = $('#palInput').value.trim().toLowerCase().replace(/^\//, '');
  palItems = [...new Set(S.cmdNames)].map(c => {
    const h = CMD_HELP[c];
    const sc = Math.max(fuzzyScore(q, c), h && q && h[1].toLowerCase().includes(q) ? 10 : -1);
    return { c, h, sc };
  }).filter(x => x.sc >= 0)
    .sort((x, y) => (y.sc - x.sc) || (!!y.h - !!x.h) || (x.c < y.c ? -1 : 1))
    .slice(0, 80);
  palSel = 0;
  paintPalette();
}
function paintPalette() {
  const list = $('#palList');
  list.innerHTML = palItems.length ? palItems.map(({ c, h }, i) =>
    `<button class="sw-item pal-item${i === palSel ? ' sel' : ''}" type="button" data-i="${i}" role="option">` +
    `<span class="pal-cmd">/${esc(c)}</span><span class="pal-desc">${esc(h ? h[1] : '')}</span>` +
    (h && h[0] !== 'weechat' ? `<small>${esc(h[0])}</small>` : '') + `</button>`).join('')
    : '<div class="sw-empty">No matching commands</div>';
  list.children[palSel]?.scrollIntoView({ block: 'nearest' });
  const cur = palItems[palSel];
  $('#palArgs').innerHTML = cur ? `<b>/${esc(cur.c)}</b> ${esc(cur.h?.[2] || '')}` : '';
}
// Puts "/cmd " in the message box, in front of anything already typed there
// that isn't a command ("hello" → "/me hello").
function pickPalette(i) {
  const it = palItems[i];
  $('#paletteDlg').close();
  if (!it) return;
  const inp = $('#input');
  const rest = inp.value.startsWith('/') ? '' : inp.value;
  inp.value = `/${it.c} ${rest}`;
  inp.focus();
  inp.selectionStart = inp.selectionEnd = it.c.length + 2;
  saveDraft(activeBuf(), inp.value);
  autosize(); updateSendBtn();
}
// Full help goes to the WeeChat core buffer, as in the terminal.
function paletteHelp(i) {
  const it = palItems[i];
  if (!it) return;
  $('#paletteDlg').close();
  const core = [...S.buffers.values()].find(b => b.name === 'core.weechat');
  sendInput({ name: 'core.weechat' }, '/help ' + it.c);
  if (core) activate(core.id);
}
