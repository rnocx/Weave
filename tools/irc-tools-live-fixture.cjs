'use strict';
const assert = require('node:assert/strict');
const net = require('node:net');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

module.exports = async function checkIrcTools(page, request, core) {
  const sockets = new Set();
  const channelCommands = [];
  let current, nick = 'weave-test';
  const server = net.createServer(socket => {
    sockets.add(socket); current = socket;
    socket.on('close', () => sockets.delete(socket));
    let input = '', user = false, caps = false, welcomed = false;
    const reply = line => socket.write(line + '\r\n');
    const welcome = () => {
      if (!user || caps || welcomed) return;
      welcomed = true;
      reply(`:irc.test 001 ${nick} :Welcome to the local test network`);
      reply(`:irc.test 004 ${nick} irc.test UnrealIRCd-6.2 io nt`);
      reply(`:irc.test 005 ${nick} NETWORK=WeaveTest CHANTYPES=# PREFIX=(ov)@+ CASEMAPPING=rfc1459 :are supported`);
      reply(`:${nick}!test@localhost MODE ${nick} :+i`);
      reply(`:irc.test 376 ${nick} :End of MOTD`);
    };
    socket.on('data', chunk => {
      input += chunk;
      while (input.includes('\n')) {
        const pos = input.indexOf('\n'), line = input.slice(0, pos).trim(); input = input.slice(pos + 1);
        const parts = line.split(' '), command = parts[0].toUpperCase();
        if (command === 'CAP' && parts[1] === 'LS') { caps = true; reply(':irc.test CAP * LS :away-notify'); }
        if (command === 'CAP' && parts[1] === 'REQ') reply(`:irc.test CAP * ACK ${parts.slice(2).join(' ')}`);
        if (command === 'CAP' && parts[1] === 'END') { caps = false; welcome(); }
        if (command === 'NICK') nick = parts[1].replace(/^:/, '');
        if (command === 'USER') { user = true; welcome(); }
        if (command === 'PING') reply(':irc.test PONG ' + parts.slice(1).join(' '));
        if (command === 'LIST') {
          channelCommands.push({ command, socket });
          reply(`:irc.test 321 ${nick} Channel :Users Name`);
          reply(`:irc.test 322 ${nick} #shared 42 :A channel available on both networks`);
          reply(`:irc.test 322 ${nick} #weechat 7 :WeeChat support`);
          reply(`:irc.test 323 ${nick} :End of LIST`);
        }
        if (command === 'JOIN') {
          channelCommands.push({ command, channel: parts[1], socket });
          const channel = parts[1];
          reply(`:${nick}!test@localhost JOIN :${channel}`);
          reply(`:irc.test 353 ${nick} = ${channel} :@${nick} alice`);
          reply(`:irc.test 366 ${nick} ${channel} :End of NAMES`);
        }
        if (command === 'WHOIS') {
          const peer = parts.at(-1);
          reply(`:irc.test 311 ${nick} ${peer} alice host.example * :Alice Example`);
          reply(`:irc.test 312 ${nick} ${peer} irc.test :Local test server`);
          reply(`:irc.test 318 ${nick} ${peer} :End of WHOIS`);
        }
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const command = async text => { await request('POST', '/api/input', { buffer_id: core.id, command: text }); await sleep(100); };
  try {
    await command('/server add weave-tools 127.0.0.1/' + server.address().port + ' -notls');
    await command('/set irc.server.weave-tools.nicks weave-test');
    await command('/connect weave-tools');
    await page.waitForFunction(() => [...S.buffers.values()].some(b => b.lv.server === 'weave-tools' && b.lv.nick === 'weave-test'));
    const buffers = (await request('GET', '/api/buffers?lines=0')).body;
    const network = buffers.find(b => b.local_variables?.server === 'weave-tools' && b.local_variables.type === 'server');
    assert.ok(network);
    await request('POST', '/api/input', { buffer_id: network.id, command: '/join #tools' });
    await page.waitForFunction(() => [...S.buffers.values()].some(b => b.lv.server === 'weave-tools' && b.lv.type === 'channel'));
    await page.evaluate(() => activate([...S.buffers.values()].find(b => b.lv.server === 'weave-tools' && b.lv.type === 'channel').id));
    await page.evaluate(() => readOperatorStatus());
    assert.equal(await page.locator('#btnModeration').isHidden(), true, 'channel @ does not grant operator tools');
    current.write(`:${nick}!test@localhost MODE ${nick} :+o\r\n`); await sleep(150);
    await page.waitForFunction(() => !document.querySelector('#btnModeration').hidden, null, { timeout: 5000 });
    assert.equal(await page.locator('#btnModeration').isVisible(), true, 'real WeeChat hdata exposes our own +o');
    await page.evaluate(() => sendInput(activeBuf(), '/whois alice'));
    await page.waitForFunction(() => activeBuf().whoisResults?.some(result => result.complete && result.lines.some(line => line.message.includes('host.example'))));
    assert.match(await page.locator('.whois-result').textContent(), /Alice Example/);
    current.write(`:${nick}!test@localhost MODE ${nick} :-o\r\n`); await sleep(150);
    await page.waitForFunction(() => document.querySelector('#btnModeration').hidden, null, { timeout: 5000 });
    assert.equal(await page.locator('#btnModeration').isHidden(), true, 'deoper removes access');
    console.log('Live IRC tools: actual user modes +o/-o and WHOIS from a loopback-only IRC fixture passed.');
    await page.waitForFunction(() => activeBuf()?.nicksLoaded);
    await command('/set weechat.look.color_nick_offline on');
    await command('/set weechat.color.chat_nick_offline 196');
    await command('/set weechat.color.nicklist_away 27');
    await page.evaluate(() => readNickStyle());
    await page.waitForFunction(() => NICK_STYLE.enabled === true);
    current.write(':alice!alice@host.example PRIVMSG #tools :WEAVE_PRESENCE_HELLO\r\n');
    await page.waitForFunction(() => !!document.querySelector('#msgs .nick[data-nick="alice"]'));
    current.write(':alice!alice@host.example PRIVMSG #tools :\x01ACTION waves\x01\r\n');
    await page.waitForFunction(() => !!document.querySelector('#msgs .row.act'));
    current.write(':alice!alice@host.example AWAY :Out for lunch\r\n');
    await page.waitForFunction(() => document.querySelector('.nk[data-nick="alice"]')?.classList.contains('away'));
    assert.equal(await page.locator('.nk[data-nick="alice"] .nk-status').textContent(), '(away)');
    assert.equal(await page.locator('#msgs .nick[data-nick="alice"]').first().textContent(), 'alice', 'away is shown only in the member list');
    assert.equal(await page.locator('#msgs .row:not(.act) .nick[data-nick="alice"]').getAttribute('class'), 'nick', 'away does not imply offline');
    const awayColor = await page.locator('.nk[data-nick="alice"] .nk-name').evaluate(el => getComputedStyle(el).color);
    assert.equal(awayColor, await page.evaluate(() => {
      const el = document.createElement('span'); el.style.color = colorCss({ rgb: xterm256(27) }); document.body.append(el);
      const color = getComputedStyle(el).color; el.remove(); return color;
    }));
    await command('/set weechat.color.nicklist_away _46');
    await page.evaluate(() => readNickStyle());
    const updatedAwayColor = await page.evaluate(() => {
      const el = document.createElement('span'); el.style.color = colorCss({ rgb: xterm256(46) }); document.body.append(el);
      const color = getComputedStyle(el).color; el.remove(); return color;
    });
    await page.waitForFunction(color => getComputedStyle(document.querySelector('.nk[data-nick="alice"] .nk-name')).color === color, updatedAwayColor);
    assert.equal(await page.locator('.nk[data-nick="alice"] .nk-name .a-u').textContent(), 'alice', 'away colors preserve configured underline in the member list');
    assert.equal(await page.locator('#msgs .nick[data-nick="alice"] .a-u').count(), 0, 'away attributes do not affect chat history');
    current.write(':alice!alice@host.example AWAY\r\n');
    await page.waitForFunction(() => !document.querySelector('.nk[data-nick="alice"]').classList.contains('away'));
    assert.equal(await page.locator('.nk[data-nick="alice"] .nk-status').count(), 0);
    current.write(':alice!alice@host.example PART #tools :Leaving\r\n');
    await page.waitForFunction(() => document.querySelector('#msgs .nick[data-nick="alice"]').classList.contains('offline'));
    assert.equal(await page.locator('#msgs .row:not(.act) .nick[data-nick="alice"] > span').evaluate(el => getComputedStyle(el).color), 'rgb(255, 0, 0)');
    await page.waitForFunction(() => document.querySelector('#msgs .row.act .nick.offline')?.textContent === 'alice');
    assert.equal(await page.locator('#msgs .row.act .nick.offline').evaluate(el => getComputedStyle(el).color), 'rgb(255, 0, 0)');
    await command('/set weechat.color.chat_nick_offline _9');
    await page.evaluate(() => readNickStyle());
    await page.waitForFunction(() => !!document.querySelector('#msgs .row:not(.act) .nick.offline .a-u'));
    const underlined = page.locator('#msgs .row:not(.act) .nick.offline .a-u');
    assert.equal(await underlined.evaluate(el => getComputedStyle(el).textDecorationLine), 'underline');
    assert.equal(await underlined.evaluate(el => getComputedStyle(el).color), await page.evaluate(() => {
      const el = document.createElement('span'); el.style.color = colorCss({ p: 9 }); document.body.append(el);
      const color = getComputedStyle(el).color; el.remove(); return color;
    }));
    assert.equal(await page.locator('#msgs .row.act .tx .a-u').textContent(), 'alice', 'only the action nickname gets the configured underline');
    current.write(':alice!alice@host.example JOIN :#tools\r\n');
    await page.waitForFunction(() => !document.querySelector('#msgs .nick[data-nick="alice"]').classList.contains('offline'));
    assert.equal(await page.locator('#msgs .row:not(.act) .nick[data-nick="alice"] .a-u').count(), 0, 'rejoining removes the offline underline');
    current.write(':alice!alice@host.example NICK :alice-new\r\n');
    await page.waitForFunction(() => document.querySelector('#msgs .nick[data-nick="alice"]').classList.contains('offline'));
    current.write(':alice-new!alice@host.example PRIVMSG #tools :WEAVE_PRESENCE_RENAMED\r\n');
    await page.waitForFunction(() => !!document.querySelector('#msgs .nick[data-nick="alice-new"]'));
    current.write(':alice-new!alice@host.example QUIT :Leaving IRC\r\n');
    await page.waitForFunction(() => document.querySelector('#msgs .nick[data-nick="alice-new"]').classList.contains('offline'));
    await command('/set weechat.look.color_nick_offline off');
    await page.evaluate(() => readNickStyle());
    await page.waitForFunction(() => document.querySelectorAll('#msgs .nick.offline').length === 0);
    console.log('Live nick presence: configured away/offline colors, AWAY/back, PART/JOIN, NICK, QUIT and disabling offline coloring passed.');
    await page.evaluate(() => openChannelList([...S.buffers.values()].find(b => b.lv.server === 'weave-tools' && b.lv.type === 'server')));
    await page.waitForFunction(() => isChannelList(activeBuf()) && activeBuf().lines.filter(channelListRow).length === 2);
    assert.match(await page.locator('#channelListSelection').textContent(), /^weave-tools ·/);
    await page.locator('#input').fill('n:weechat');
    await page.locator('#btnSend').click();
    await page.waitForFunction(() => !activeBuf().channelBusy && activeBuf().lines.filter(channelListRow).length === 1);
    assert.equal(await page.locator('.row.free[role=button]').count(), 1);
    await page.locator('[data-channel-action="reset"]').click();
    await page.waitForFunction(() => !activeBuf().channelBusy && activeBuf().lines.filter(channelListRow).length === 2);
    await page.locator('[data-channel-action="users"]').click();
    await page.waitForFunction(() => !activeBuf().channelBusy);
    await page.locator('.row.free[role=button]').filter({ hasText: '#shared' }).click();
    await page.waitForFunction(() => !activeBuf().channelBusy);
    await page.locator('[data-channel-action="join"]').click();
    await page.waitForFunction(() => activeBuf()?.lv.server === 'weave-tools' && activeBuf()?.short_name === '#shared');
    await command('/server add weave-list-other 127.0.0.1/' + server.address().port + ' -notls');
    await command('/set irc.server.weave-list-other.nicks weave-test');
    await command('/connect weave-list-other');
    await page.waitForFunction(() => [...S.buffers.values()].some(b => b.lv.server === 'weave-list-other' && b.lv.nick === 'weave-test'));
    await page.evaluate(() => openChannelList([...S.buffers.values()].find(b => b.lv.server === 'weave-list-other' && b.lv.type === 'server')));
    await page.waitForFunction(() => isChannelList(activeBuf()) && activeBuf().lv.server === 'weave-list-other' && activeBuf().lines.filter(channelListRow).length === 2);
    await page.locator('.row.free[role=button]').filter({ hasText: '#shared' }).click();
    await page.waitForFunction(() => !activeBuf().channelBusy);
    await page.locator('[data-channel-action="join"]').click();
    await page.waitForFunction(() => activeBuf()?.lv.server === 'weave-list-other' && activeBuf()?.short_name === '#shared');
    const listRequests = channelCommands.filter(c => c.command === 'LIST');
    const joins = channelCommands.filter(c => c.command === 'JOIN' && c.channel === '#shared');
    assert.equal(listRequests.length, 2);
    assert.equal(joins.length, 2);
    assert.notEqual(joins[0].socket, joins[1].socket, 'identical channel names join on distinct IRC connections');
    assert.equal(joins[0].socket, listRequests[0].socket);
    assert.equal(joins[1].socket, listRequests[1].socket);
    console.log('Live channel lists: LIST rows, native filter/sort, selection, and joining the same name on two networks passed.');
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => server.close(resolve));
  }
};
