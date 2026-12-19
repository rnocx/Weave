<p align="center"><img src="docs/icon.png" width="128" height="128" alt="Weave icon"></p>

# Weave

A self-contained web client for [WeeChat](https://weechat.org/)'s **API relay**
(WeeChat ≥ 4.3). The hosted app uses three static files: `index.html`,
`weave.css` and `weave.js`. The release ZIP includes a self-contained HTML file
and a README. Browser use needs no build tools or hosted backend; it connects
directly to your relay.

For development, JavaScript is split by responsibility under [`src/`](src/README.md).
`python3 tools/build-web.py` generates the committed `weave.js`; browser use
still needs no build step. See [development checks](docs/development.md) for
the macOS build checks and tests against the latest stable WeeChat and `main`.

Native shells reuse the same interface: [macOS](macos/README.md) and
[Android](android/README.md). The Android app bundles the web UI in an APK and
adds Keystore-backed passwords, notifications, file picking and link sharing.
Background notifications on Android are currently best-effort.

![Weave in dark mode: sidebar grouped by server, a channel with a highlighted mention, and the member list](docs/screenshots/dark.png)

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/light.png" alt="Light mode with the Catppuccin Latte theme"></td>
    <td width="50%"><img src="docs/screenshots/palette.png" alt="Command palette listing WeeChat commands with their arguments"></td>
  </tr>
  <tr>
    <td align="center">Light mode (Catppuccin Latte)</td>
    <td align="center">Command palette</td>
  </tr>
</table>

<details>
  <summary>Settings and colour themes</summary>
  <p><img src="docs/screenshots/settings.png" alt="Appearance settings with dark and light colour themes, accent colours, and chat font controls"></p>
</details>

<details>
  <summary>Script manager controls</summary>
  <p><img src="docs/screenshots/scripts.png" alt="WeeChat script buffer with clickable rows and controls for loading, autoload, holds, installation, removal, and catalogue refresh"></p>
</details>

<details>
  <summary>OTR status and menu</summary>
  <p><img src="docs/screenshots/otr.png" alt="Private chat with an amber lock in the header, the OTR menu open, and lock icons next to encrypted chats in the sidebar"></p>
</details>

<p align="center">
  <img src="docs/screenshots/phone.png" width="260" alt="Phone layout: stacked messages and the message box">
  &nbsp;&nbsp;
  <img src="docs/screenshots/phone-drawer.png" width="260" alt="Phone layout: buffer drawer open">
</p>

## Features

- Real-time chat over the relay's JSON/WebSocket API (`/api`), with automatic
  reconnect and exponential backoff
- **Hashed authentication**: the client asks the relay which algorithm it wants
  (`POST /api/handshake`) and sends a salted PBKDF2/SHA-2 hash, so your password
  is never sent in plain text. It falls back to a plain password if the
  handshake isn't reachable
- Sidebar grouped by IRC server, with unread and mention badges and
  collapsible groups; joining a channel from the sidebar. Drag its edge to
  resize it (double-click the edge to reset)
- Quick switcher (<kbd>Ctrl</kbd>+<kbd>K</kbd>) with fuzzy matching
- **Command palette** (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>, or type
  `/` in the message box): every command your WeeChat has, with descriptions
  and arguments; <kbd>Enter</kbd> inserts it, <kbd>Shift</kbd>+<kbd>Enter</kbd>
  shows its full `/help`
- Search within a buffer (<kbd>Ctrl</kbd>+<kbd>F</kbd>): highlighted matches,
  step through them, "Only matches" filter, and "Search older" to pull more
  history from the relay
- Pin buffers to the top and reorder networks and their channels in the sidebar.
  On desktop, drag network headings or channel rows. On phones, long-press a
  network or a channel for Move up / Move down. The network menu (right-click
  or long-press its name) also has Join a channel and Browse channels. Order is kept on this device; WeeChat's
  buffer numbers don't change. Network menus can reset network or channel order.
- "Mark all as read" (<kbd>Shift</kbd>+<kbd>Esc</kbd>), synced to WeeChat's hotlist
- Clean message view: day separators, an unread marker, grouping of consecutive
  messages, highlight styling, compact join/part rows, `/me` actions
- The eye button runs WeeChat's `/filter toggle @`, toggling all filters for
  the current buffer, including existing history. This affects WeeChat and
  other clients too. Settings → Chat → WeeChat smart filter separately controls
  the global `irc.look.smart_filter` option, which tags new IRC events.
  Message visibility follows WeeChat's display flags; Hide all join/part/quit
  is a separate local display setting.
  Older relays refresh the option every 15 seconds while Weave is visible;
  relays with option-change events update it immediately.
  The eye reflects WeeChat's per-buffer filter switch: crossed out and highlighted
  when enabled, open when disabled. Weave reads this switch through a private
  buffer local variable, including on 4.10.5, and checks the active buffer every
  15 seconds for changes made elsewhere.
- WeeChat colours rendered faithfully and contrast-corrected for the light and
  dark themes
- Away members use WeeChat's `weechat.color.nicklist_away` colour. Enable
  `/set weechat.look.color_nick_offline on` to recolour nicknames in channel
  history when they leave, using `weechat.color.chat_nick_offline`. This also
  applies to `/me` actions; away members remain present. Changes to these
  settings refresh immediately on newer relays, or within 15 seconds on older
  relays while Weave is visible.
- **Colour themes**: pick one for dark mode (Weave, Solarized, Gruvbox,
  Catppuccin Mocha, Nord, Dracula, Monokai, Tokyo Night, One Dark, Glacier) and
  one for light mode (Weave, Solarized, Gruvbox, Catppuccin Latte). Each sets
  the 16 terminal colours IRC colours use, from iTerm2-Color-Schemes, and the
  theme's own accent unless you pick one
- Member list with ranks (ops, voiced, …) and a nick menu (mention, query,
  whois, kick/ban for ops). Its width fits the longest nickname by default;
  drag its left edge to resize, or double-click it to restore automatic sizing
- Optional coloured initials for private messages in the buffer list
  (Settings → Appearance → Private message avatars); turn them off to use
  person outlines
- **Server-side tab completion** via `POST /api/completion`: nicks, commands,
  channels and options, exactly as in WeeChat
- Input history, multi-line input, per-buffer drafts
- Infinite scroll-back that loads older lines on demand
- WeeChat's tool buffers work like in the terminal (`/fset`, `/script`, …):
  their own keys (e.g. <kbd>↑</kbd>/<kbd>↓</kbd>, <kbd>Alt</kbd>+<kbd>Space</kbd>,
  <kbd>Alt</kbd>+<kbd>Enter</kbd>) are passed through
- **fset, the options editor:** click or tap an option to select it, click it
  again to edit its value in the message box, a toolbar for touch screens
  (Edit, Toggle, −1/+1, Reset, Unset, Mark, Details), and typing filters the
  options
- **Script manager controls:** open `/script`, then click or tap a row to
  select it. Use the toolbar to view details, load, unload, reload, toggle
  autoload, hold, install, update, or remove a script. Installing, removing,
  and enabling downloads ask for confirmation. Autoload controls loading at
  startup; it doesn't change whether a script is loaded now. Type words, tags,
  or a language in the message box to filter; Reset filter restores the list.
  Refresh catalogue updates WeeChat's cached repository list. WeeChat reports
  errors, including held scripts, missing language plugins, and failed downloads.
  If downloads are disabled and `/script` won't open a buffer, run
  `/script enable`, then `/script` again.
- **Network channel lists:** choose Browse channels from a network's menu or
  Join popup to open its WeeChat `/list` buffer. Click or tap a row, then Join
  channel. The toolbar also refreshes the list, resets the filter, and sorts
  by name or user count. Each network has its own list and actions. Arrow keys
  move the selection and Ctrl+J joins it. Enter WeeChat filters in the message
  box, such as `n:weechat`, `t:support`, or `u:100`. Joining verifies the row
  against the server before sending the command.
- Read-state sync: clears WeeChat's hotlist and moves its read marker as you
  read. Optionally switches WeeChat's current buffer too
- Typing notifications: a label above the message box names who is typing, and
  your own typing goes back to WeeChat. Slash commands don't count. Needs a
  WeeChat 5.0.0 (currently a development build) with relay typing support,
  and an IRC server that supports typing notifications. The relay API version
  alone does not indicate support. One switch in Settings turns it off
- **Custom CSS:** Settings → Customization takes your own styles for the page and
  the standalone app, previewed as you type and kept in this browser's storage,
  so they come back on your next visit. A switch turns them off without losing
  the text. If a rule makes Weave unusable, add `?nocss` to the address to load
  the page without them, then fix or clear the CSS in Settings. See
  [customization](docs/customization.md) for examples and how to write your own
  colour theme.
- **OTR status for private chats:** a lock in the header shows whether
  WeeChat's native `otr` plugin has an encrypted session with that person. Grey
  means plain text, amber means encrypted but unverified, green means verified,
  and encrypted chats get a small lock in the sidebar too. The lock opens a menu
  to start or end a session, verify the person with a question and a shared
  secret, trust their fingerprint (it asks for a second click), and print
  `/otr status` in the chat. WeeChat keeps the keys and does the encryption.
  Weave only sends `/otr` commands and reads the state. OTR covers private chats
  only, so channels get no lock. The native `otr` plugin is only in WeeChat's
  development branch (5.0.0-dev) and not in stable 4.10.5. On a relay without
  it, Weave hides the lock.
  **The `otr` item must be on a WeeChat bar.** The plugin only keeps a chat's
  state up to date while that item is shown, and the default status bar includes
  it. If you customized `weechat.bar.status.items` and left it out, add it, for
  example `/set weechat.bar.status.items "buffer_name+(buffer_modes)+[buffer_nicklist_count],[otr],[typing]"`
  (keep your own items and add `[otr]`), then close and reopen the chat. Without
  the item Weave shows "OTR status unknown" in the header rather than guess.
- Desktop notifications for highlights and private messages; unread count in
  the page title and favicon. Notifications can be dismissed (× on in-app
  ones) and are cleared when you open their buffer
- **Per-buffer notifications** from the buffer menu (right-click / long-press):
  all activity, messages, highlights and private messages, or mute. These use
  WeeChat’s per-buffer notify setting; changes here also update WeeChat. Older
  relays poll for settings changed elsewhere every 15 seconds.
  Previous browser-only notification preferences are discarded.
- **Message menu** (right-click / long-press a message): reply to the sender,
  quote it, copy its text or its links
- **File uploads** to your own [Jirafeau](https://gitlab.com/jirafeau/Jirafeau)
  server, or to [Litterbox](https://litterbox.catbox.moe),
  [tmpfiles.org](https://tmpfiles.org) or [Filebin](https://filebin.net): attach, drag and
  drop, or paste a screenshot, and the link goes into your message
  (see [File uploads](#file-uploads))
- Optional inline image and video previews (off, on click, or automatic)
- Themes: system, light or dark; 7 accent colours; sans or mono font; text-size
  slider from 10–20 px; comfortable or compact density across chat, buffers and
  members; 12/24h clock
- Works on phones (portrait and landscape): see [On phones](#on-phones)

## WeeChat setup

Weave's IRCop moderation button appears when WeeChat reports your own user
mode `+o` on the selected network. Channel operator status (`@`) does not enable
it. The UnrealIRCd tools provide WHOIS, KILL, temporary GLINE and GLINE removal.
Moderation commands show the exact command for confirmation and recheck oper
status before sending; the IRC server enforces your oper account's privileges.
Detection uses WeeChat's live server state and works with 4.10.5 and development
relays. No IRC server configuration or oper credentials are changed by Weave.

WHOIS requested through Weave, from a member menu or `/whois`, also appears in
the originating buffer. Results remain there if you switch buffers while the
query runs. They are local to the running app; WeeChat's normal routing and
server history stay intact, including for other clients.

Requires **WeeChat 4.3 or newer**. The API relay was introduced in WeeChat 4.3;
earlier versions are not supported.

Active support targets are the latest stable WeeChat release (currently 4.10.5)
and upstream `main` (currently 5.0.0-dev). Older API relays are best effort.
Weave detects optional relay capabilities instead of assuming every development
build with the same API version has the same features. Newer relays provide
live filter-change events and history counts; 4.10.5 keeps the polling and
raw-line history fallbacks. When supported, history pages count visible messages
and retain filtered lines between them, so filtered activity does not crowd out
the conversation. Read markers also handle an unread buffer with no last-read
line and a marker line missing from loaded history.

```
/set relay.network.password "a-strong-password"
/relay add tls.api 9000        # TLS (needs relay.network.tls_cert_key)
# or, on a trusted LAN / localhost only:
/relay add api 9000
```

Don't use ports 6665–6669 or 6697: browsers refuse to connect to them.

## Running it

For a ready-to-use release, download **weave.zip** from the GitHub release assets
or the hosted app. It contains a self-contained `index.html` and its README.
GitHub's automatic **Source code** archives contain development sources and
defaults, including `version: 'development'`.

A source checkout uses three static files; keep them together. Pick one:

- **Open it directly**: `index.html` via `file://` works against a `ws://` relay.
- **Open it on Android**: use `index.html` from the built `weave.zip` download
  (extract it first, then open it in a browser with JavaScript enabled).
  That HTML embeds the styles and script, because Android file openers may not
  give the browser access to neighboring files. The source `index.html` still
  needs `weave.css` and `weave.js` beside it. A file preview that disables
  JavaScript cannot run Weave; use the hosted app in that case. Local-file
  relay authentication and uploads remain subject to browser security rules.
  If the hosted app connects but the download does not, expand **Connection
  details** after trying Connect and copy its text. It reports the page scheme,
  secure-context and crypto support, and login stages; relay addresses,
  passwords and TOTP codes are omitted.
- **Serve it locally**: `python3 -m http.server 8080`, then open
  <http://localhost:8080>.
- **Host it behind your web server** (recommended). Serve the folder and
  proxy `/api` to the relay on the same origin, so a single TLS certificate
  covers both. The connect form defaults to the page's own host, port 443,
  TLS on.

### Configure a downloaded release

In the built ZIP, edit the `weave-config` JSON block near the top of `index.html`:

```html
<script id="weave-config" type="application/json">
{
  "mode": "personal",
  "uploadBackend": "off",
  "uploadUrl": "",
  "uploadTime": "day"
}
</script>
```

Save the file and reload the page. Public mode shows the privacy note and
relay-owner checklist; personal mode hides them and defaults to the page's host
for a new connection. **Connection details stays visible in both modes.** These
modes control setup guidance and defaults; they use the same relay authentication.

Saved connection details and upload preferences stay on this device when you
change modes. Existing saved preferences take precedence over deployment defaults.
The release build sets the version; keep it out of this configuration block.

The JSON block is data, so edits leave the embedded script's security hash
intact. Do not edit the embedded app code. The ZIP includes its own instructions
for mode changes and upload defaults.

Older ZIPs included separate `weave.js` and `weave.css` files even though the HTML
used embedded copies. Editing those separate files had no effect. If your HTML
has no `weave-config` block, use a newer built download or build it from source.

### Caddy

```caddy
chat.example.com {
    root * /var/www/weave
    file_server
    @relay path /api /api/*
    reverse_proxy @relay 127.0.0.1:9000 {
        transport http {
            keepalive off
        }
    }
}
```

### nginx

```nginx
# Put the map in nginx's http context, outside the server block.
map $http_upgrade $weave_connection {
    default upgrade;
    ''      close;
}

# Put these locations inside the server block.
location / {
    root /var/www/weave;
    index index.html;
}
location ~ ^/api(?:/|$) {
    proxy_pass http://127.0.0.1:9000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $weave_connection;
    proxy_read_timeout 1d;
}
```

With a proxy in front, the relay itself can be a plain `/relay add api 9000`
bound to localhost (`/set relay.network.bind_address "127.0.0.1"`).

Close the short-lived HTTP connections to the relay after each response, as
these examples do. An unauthenticated `/api/handshake` can succeed but leave an
idle connection that later logs `relay: authentication failed` when WeeChat's
authentication timeout expires. WebSocket connections stay open for chat.
The deployment templates in `deploy/Caddyfile` and `deploy/nginx.conf` include
these relay blocks as commented examples; uncomment them only when hosting
your own relay alongside Weave.

### Mac app

`macos/` holds a native macOS shell: a `WKWebView` around these same three
files. It builds from the files in this folder, so one edit updates both. On
top of the web app it adds:

- System notifications and an unread-mentions badge on the Dock icon
- The remembered password in the **macOS Keychain** instead of browser storage
- **Self-signed relay certificates**, trusted on first use: Weave shows the
  certificate's SHA-256 fingerprint once, remembers it for that host and port,
  and warns if it ever changes (File → Forget Trusted Certificates resets this)
- Native menus and shortcuts, including Go → Command Palette… (⇧⌘P)
- Closing the window keeps the connection and notifications running

See `macos/README.md` for building it.

### Public hosting

Weave can also be hosted publicly, so anyone opens it from one address and
connects to *their own* relay. The server only delivers the three files: it
stores nothing and never sees chat traffic or passwords, since the browser
talks straight to the user's relay. See `PUBLIC-HOSTING.md` for the full plan.

A public copy is live at **<https://weave.nixsec.se/>**. Published releases deploy
through `.github/workflows/pages.yml`. To use it, allow its origin on your relay
(see the [checklist](#relay-owner-checklist)):

```
/set relay.network.websocket_allowed_origins "^https://weave\.nixsec\.se$"
```

The supplied Caddy and nginx configurations set the security and cache headers
listed below. Public mode also refuses to run inside another site’s frame.

To host your own public copy:

1. Build the public copy: `deploy/build-public.sh [source-url]`. It writes
   `deploy/dist/` with `CONFIG.mode` set to `'public'`, no Jirafeau default,
   and `weave.zip` (the app, for people who'd rather host it themselves or
   open it locally). Requires Python 3 and zip. The zip's `index.html` embeds
   the CSS and JavaScript for local opening, including on Android, and has an
   editable `weave-config` JSON block near the top. The ZIP contains only that
   HTML and its README; the hosted copy keeps the three app files separate.
2. Copy `deploy/dist/*` to the web root and use `deploy/Caddyfile` or
   `deploy/nginx.conf`. Both serve only the app's files over HTTPS, write no
   request logs, and send the security headers (`frame-ancestors 'none'`,
   `no-referrer`, `nosniff`, HSTS, a locked-down `Permissions-Policy`,
   `Cache-Control: no-cache` with ETags).

On a published GitHub release, the workflow attaches the built `weave.zip`,
downloads it again to verify its bytes, and uploads the same archive to the
website. The website keeps its separate versioned HTML, CSS and JavaScript.

In public mode:

- The connect form starts empty and TLS on, unless a WeeChat relay answers at
  the page's own address, in which case it's filled in.
- Uploads are **Off** until a user picks a service in Settings.
- The connect screen shows a privacy note and the relay-owner checklist
  below, with the exact `websocket_allowed_origins` command for the page's
  address.
- Before connecting, the only request other than the page itself is that
  check of the page's own `/api/handshake`; after that, only the user's relay.

#### Relay-owner checklist

To use a publicly hosted Weave (say `https://weave.example.com`), your relay
needs:

1. **TLS:** `/relay add tls.api 9000` with a certificate your browsers trust,
   or a reverse proxy or Tailscale Serve in front of a plain `api` relay. An
   HTTPS page can't connect to plain `ws://`, and self-signed certificates
   have to be accepted on every device, which is awkward on phones.
2. **To be reachable** from wherever your browser runs: over the internet, or on
   the same VPN or tailnet as your device.
3. **To allow the Weave origin:**
   `/set relay.network.websocket_allowed_origins "^https://weave\.example\.com$"`
4. **`relay.network.allowed_ips`** to allow your devices (or `127.0.0.1` when a
   proxy sits in front).
5. **A strong relay password.** It's sent hashed when the relay supports it
   (WeeChat's API answers cross-origin handshakes, so this works from any
   address).

Relays on private or Tailscale addresses may make the browser ask for
local-network access (e.g. Chrome's "Local Network Access" prompt).
Tap **Connect** and choose **Allow** when asked. Weave allows up to a minute
for the prompt during the initial handshake. If permission is needed before
an automatic connection, Weave asks you to tap Connect first.
If access was blocked, enable it for the Weave site in your browser settings.
In Chrome on Android: **Settings → Site settings → Local network access**.
Permission for Chrome itself, or for another site such as Glowing Bear, does
not grant permission to Weave. Browsers that do not support this permission
continue using their normal connection behavior.

### Self-signed certificates

If the relay uses a self-signed certificate, the connection fails until the
browser trusts it. The connect screen's error then links to
`https://host:port/api/version`: open it, accept the warning, and connect
again. The Mac app asks instead: it shows the certificate's fingerprint and,
if you trust it, remembers it (see [Mac app](#mac-app)).

## File uploads

To upload, click 📎 in the message box, drop files onto the chat, or paste an
image. The link is inserted into the message box (or, if you choose, sent
right away). Four services are supported; pick one under
**Settings → File uploads**:

| | **Jirafeau** | **Litterbox** | **tmpfiles.org** | **Filebin** |
|---|---|---|---|---|
| Hosting | Your own server | Public (catbox.moe) | Public | Public |
| Setup | A CORS header on the server (below) | None | None | None |
| Max size | Your `maximal_upload_size` | 1 GB | 100 MB | Not published |
| Kept for | Any duration your server allows | 1 h, 12 h, 1 day or 3 days | 1 h, 6 h, 1 day or 2 days | About 6 days |
| Link goes to | The file (inline view for media) | The file | A download page | The file |
| Delete early | Yes: delete links under Recent uploads | Not possible | Not possible | Yes, on the bin page ("Manage…" under Recent uploads) |
| Progress bar | Yes | No (animated bar) | Yes | Yes |

The public services need no account, and anyone with a link can download the
file until it expires. Don't use them for anything private.

In a source checkout, set deployment defaults in the `CONFIG` block in
`src/core.js`, then regenerate `weave.js`. Each user can change upload
preferences in Settings:

```js
const CONFIG = {
  mode: 'personal',                          // 'public': no upload default (see Public hosting)
  uploadBackend: 'jirafeau',                 // 'jirafeau', 'litterbox', 'tmpfiles', 'filebin' or 'off'
  uploadUrl: 'https://files.interdo.me/',   // Jirafeau base URL
  uploadTime: 'day',
  ...
};
```

### Litterbox

Uploads go to [litterbox.catbox.moe](https://litterbox.catbox.moe) with no
account. Anyone with the link can download the file until it expires. The
link keeps the file's extension, so chat clients show image previews. Don't
use it for anything private.

Litterbox rejects the CORS preflight a browser sends when a page tracks upload
progress, so Litterbox uploads show an animated "Uploading…" bar instead of a
percentage. Its firewall can also temporarily block a network after many
failed requests; the app then reports HTTP 403.

### tmpfiles.org

Uploads go to [tmpfiles.org](https://tmpfiles.org)'s API. The link opens the
file's download page rather than the file itself: tmpfiles.org's direct links
are signed and only work for a short time, so they can't be shared. Chat clients
therefore show no image preview for these links.

### Filebin

Uploads go to [filebin.net](https://filebin.net). Filebin keeps files in
"bins", and anyone who knows a bin's address can see and delete everything in
it. So Weave gives every upload its own randomly named bin. The link points
straight at the file and keeps its extension. File names are simplified to
letters, digits, `.`, `-` and `_`.

Filebin's CORS setup allows uploads from a web page but not the `DELETE`
request used for deleting. To delete a file, open **Manage…** next to it under
Recent uploads: that's the bin's page on filebin.net, which has a delete
button.

### Jirafeau

Tested with Jirafeau 4.7. Settings also offer an upload password (if the
server requires one), one-time downloads, and a **Test** button that checks the
server. Links to images, video, audio and plain text use Jirafeau's inline view
(`&p=1`) and carry the file name after `#`: `…/f.php?h=abc&p=1#cat.png`. The
server ignores that part, but readers see what the file is and chat clients
recognise it as media. Recent uploads, with their delete links, are listed in
Settings.

Uploads use Jirafeau's chunked API (`script.php?init_async/push_async/end_async`,
the same one its web page uses). Chunks are sized from the server's
`get_capacity`, so PHP's `upload_max_filesize` / `post_max_size` don't cap the
file size; the only limit is Jirafeau's `maximal_upload_size`. If a proxy
rejects a chunk as too large (HTTP 413), the client retries with smaller ones.

### Recent uploads

Settings lists recent uploads saved on this device. Entries with a recorded
expiry are removed automatically at startup, when Settings opens, while the list
is visible, and when the app resumes. No file links are fetched to check whether
they still work; that could consume a one-time download.

**Remove from list** forgets the local entry and offers Undo for eight seconds.
It does not delete the hosted file. Use **Delete…** for Jirafeau or **Manage…**
for Filebin to remove a file through its service.

New Jirafeau entries estimate expiry from the lifetime sent when the upload
starts. Older entries without an expiry stay until removed manually. Filebin
uses the expiry returned by its API; if it is unavailable, the entry remains
with “Expiry unknown”. Files deleted early or consumed by a one-time download
may need manual removal from the list.

### Server requirement: CORS

The browser only lets Weave read Jirafeau's responses if `script.php` sends
an `Access-Control-Allow-Origin` header. Jirafeau doesn't do this by default.
Without it, uploads fail with "Can't talk to the upload server".

**Apache** (in the Jirafeau vhost; needs `mod_headers`, e.g. `a2enmod headers`):

```apache
<Files "script.php">
    Header always set Access-Control-Allow-Origin "https://chat.example.com"
</Files>
```

**nginx** (inside the `location` that runs `script.php` through PHP):

```nginx
add_header Access-Control-Allow-Origin "https://chat.example.com" always;
```

Use the exact origin Weave is served from (scheme, host and port, with no
trailing slash). `*` also works, and is needed if you open Weave from
`file://`, but it lets any website use your upload API from its visitors'
browsers. No preflight handling is needed: uploads are plain `multipart/form-data`
POSTs.

Alternatively, serve Jirafeau under the same origin as Weave through a
reverse proxy (e.g. `https://chat.example.com/files/` → Jirafeau) and set that
URL in Settings; then no CORS header is required.

Not supported: Jirafeau download passwords (`download_password_requirement =
'required'`) and client-side encryption options beyond what the server does
itself (`enable_crypt` links work).

## Keyboard shortcuts

| Keys | Action |
|---|---|
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> | Jump to buffer |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd> | Command palette (or type `/` in an empty message box). <kbd>Enter</kbd> inserts the command, <kbd>Shift</kbd>+<kbd>Enter</kbd> shows its `/help` |
| <kbd>Alt</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> | Previous / next buffer |
| <kbd>Alt</kbd> + <kbd>A</kbd> | Next buffer with activity (mentions first) |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>F</kbd> | Search this buffer (<kbd>Enter</kbd> older, <kbd>Shift</kbd>+<kbd>Enter</kbd> newer) |
| <kbd>Shift</kbd> + <kbd>Esc</kbd> | Mark all buffers as read |
| <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> | Move the current buffer up / down in the sidebar |
| Right-click a buffer | Buffer menu: pin, move, mark as read, WeeChat notifications (all / message / highlight / none), leave (long-press on touch screens) |
| Right-click a message | Message menu: reply, quote, copy text, copy links (long-press on touch screens) |
| In `/fset`, `/script`… | The buffer's own WeeChat keys (e.g. <kbd>↑</kbd>/<kbd>↓</kbd>, <kbd>Alt</kbd>+<kbd>Space</kbd> toggle, <kbd>Alt</kbd>+<kbd>Enter</kbd> edit, <kbd>Alt</kbd>+<kbd>F</kbd> <kbd>Alt</kbd>+<kbd>R</kbd> reset) |
| <kbd>Alt</kbd> + <kbd>1</kbd>…<kbd>0</kbd> | Buffer by number |
| <kbd>Tab</kbd> / <kbd>Shift</kbd>+<kbd>Tab</kbd> | Complete (cycle forward / back) |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Input history |
| <kbd>Shift</kbd> + <kbd>Enter</kbd> | New line |
| <kbd>PgUp</kbd> / <kbd>PgDn</kbd> | Scroll messages |
| <kbd>Esc</kbd> | Close menus and drawers |

Start typing anywhere to focus the input.

## On phones

On narrow screens, and on phones held sideways, Weave switches to a phone layout:

- **Buffers and members** are drawers: tap ☰ or swipe right for buffers, tap
  the member count or swipe left for members. A dot on ☰ shows activity in
  other buffers (red for mentions).
- **Back** (Android button or gesture) closes the open drawer, menu or
  settings instead of leaving the app.
- **Messages** are stacked: nick and time on one line, the text below, using
  the full width.
- **The ⇥ button** in the message box does nick/command completion, since
  phone keyboards have no Tab key. It and Send keep the keyboard open.
- **Nick menus** open as bottom sheets; **Settings** is full screen.
- Tap targets are finger-sized, and inputs use 16px text so iOS doesn't zoom
  in when you tap them. On iOS the layout follows the on-screen keyboard, so
  the message box stays visible above it.

### Install as an app

Weave can be installed to the home screen or desktop, and then opens in its
own window without the browser's address bar:

- **Android / Chrome / Edge:** Settings → App → **Install** (or the browser's
  own install menu entry).
- **iPhone / iPad:** in Safari, tap Share → **Add to Home Screen**.

To update an installed app, open **Settings → About → App updates**.
Before connecting, use the **App updates** icon beside the Weave logo.
**Check for updates** compares your running version with the copy on the server.
**Refresh app** downloads the page and its app files, then reloads Weave. Your
settings and saved drafts stay on the device. Reconnect to your relay if needed.
If a download fails, the current app stays open so you can try again later.
These controls are available in browser tabs too; downloaded local files must
be replaced with a fresh download.

The manifest and icons are generated by the page itself (in your accent
colour), so no extra files are needed. **Installing requires HTTPS** (or
`localhost`): from a plain `http://` address, such as a LAN or Tailscale IP,
browsers refuse with "This app cannot be installed". HTTPS also lets the
client hash your relay password instead of sending it in plain text.

#### HTTPS on a tailnet with Tailscale Serve

If you reach Weave over [Tailscale](https://tailscale.com), Tailscale Serve
gives it a real certificate without opening anything to the internet:

1. In the Tailscale admin console, under **DNS**, make sure MagicDNS is on and
   enable **HTTPS Certificates**.
2. On the machine running WeeChat, put the relay at the root of an HTTPS port
   and Weave under `/weave` (`8443` avoids clashing with another web server
   on 443):

   ```sh
   sudo tailscale serve --bg --https=8443 http://127.0.0.1:9000
   sudo tailscale serve --bg --https=8443 --set-path /weave /path/to/weave
   ```

   Point it at WeeChat's plain `api` port, not `tls.api`: Tailscale already
   provides the TLS. Browsers still connect with `wss://`, and only the hop
   inside the machine is unencrypted.

   Tailscale Serve strips a handler's path prefix before forwarding, and
   WeeChat only accepts its WebSocket at exactly `/api`. That's why the relay
   is mounted at `/`, which is forwarded unchanged, rather than at `/api`.

3. Open `https://<machine>.<tailnet>.ts.net:8443/weave/` on your devices. The
   connect form fills in that host, port 8443, TLS on and path `/api` by itself.

The relay then sees connections from `127.0.0.1`, so `relay.network.allowed_ips`
must include `127.0.0.1` (or be empty); you don't need to list each device.
Undo with `sudo tailscale serve --https=8443 off`.

## Privacy and storage

Settings (including an upload password, if set), recent upload links with
their delete codes, the last connection (host, port, TLS), input history and
the sidebar layout (pins and order) are kept in
`localStorage`. The password is stored only if you tick **Remember password**:
unencrypted in a browser, and in the Keychain in the Mac app. Input lines that look like secrets (NickServ/ChanServ
commands, `/secure`, `/oper`, channel keys, password options) are never saved
to history, and saving history can be turned off in Settings.
Media previews load images from the linked hosts, so they're off by default
("on click").

## Connection behaviour

Relay typing support was added upstream on 18 November 2026 in
[commit 0bc820ec](https://github.com/weechat/weechat/commit/0bc820ecd2f36cd403a9d81cb184351d2fe86787),
while the relay API version remained 0.7.0. Older 5.0.0-dev builds may lack it.
Sending typing status to IRC also requires `irc.look.typing_status_self` to be enabled.

- The client pings the relay every 30 seconds and reconnects if there's no
  answer within 10. It also checks immediately when the tab becomes visible
  again or the network changes.
- If a login is rejected, the client asks the relay why and says so: a wrong
  password, or a device clock more than `relay.network.time_window` seconds
  off (hashed passwords are salted with the current time). Over TLS, a clock
  problem falls back to the plain password automatically.
- A rejected login during reconnect goes straight back to the login screen
  instead of retrying. If the relay is unreachable, retries continue with
  backoff; after 5 failures the banner offers **Back to login**.
- Sending more than 3 lines at once asks for a second <kbd>Enter</kbd>.

## Notes

- WeeChat logs `relay: error decoding websocket frame` whenever a browser
  closes the connection normally. That's the relay reacting to the standard
  close frame and is harmless.
- Tested against WeeChat 4.9.0 (relay API 0.4.1) and 4.9.3. The command
  palette's descriptions come from WeeChat 4.9's `/help`.

### Website releases

The release version is stored in `VERSION` and is shared by the website, built
download and macOS Release builds. Increment the
patch number for fixes, minor number for new features, and major number for
breaking changes. Update the changelog and commit the version with the release changes.

To deploy, publish a GitHub release with a matching tag, such as `v1.0.0`,
pointing at that commit. The workflow builds the tagged code and deploys over
SSH on port 2222. Drafts, prereleases, and pushes to main do not deploy.
Tags must match VERSION exactly or deployment stops.

Each release builds `weave.zip` once and checks its embedded app against the
hosted files. The workflow attaches the ZIP to the GitHub release, downloads it
again and compares the bytes. It uploads that same archive to the website under
a temporary name and checks its
SHA-256 checksum on the server before replacing `/var/www/weave/weave.zip`.
It then uploads the website and verifies all four files. The download URL
includes the release version (`weave.zip?v=1.1.0`, for example) so browsers don't
reuse an older cached ZIP. The deployment server needs `sha256sum`. The workflow
needs `contents: write` to attach the release asset. Users should download **weave.zip** from the release
assets; GitHub’s automatic Source code archives keep the development defaults.

Manual runs under Actions → Deploy website → Run workflow only build and
check SSH access; they never upload files. Configure the repository secrets
`DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, and `DEPLOY_KNOWN_HOSTS` first.
The server must serve `/var/www/weave`, and the deployment user must be able
to write there.

### TOTP authentication

Enable **Two-factor authentication (TOTP)** on the connection form when TOTP
is configured on the relay. Enter the six-digit authenticator code alongside
your relay password. TLS is required. Weave sends the code through the
`totp.weechat.<code>` WebSocket subprotocol.

Browser TOTP support was added to **WeeChat 5.0.0** (currently development
builds) on 11 November 2026 in
[commit b46857db](https://github.com/weechat/weechat/commit/b46857dba37e2ba4ee571c7b7a3f3ae8e4467085).
Older 5.0.0-dev builds may lack it; the experimental branch is no longer required.

Codes are never saved and are cleared after successful or rejected login.
Automatic connection is disabled in this mode; after a disconnect, enter a
fresh code to reconnect.

#### Older relays and reverse proxies

Older relays accept TOTP in the `x-weechat-totp` request header. Browser
JavaScript cannot set custom headers on a WebSocket connection, so Weave
cannot send that header directly. A reverse proxy can extract the six-digit
code from `totp.weechat.<code>` in
`Sec-WebSocket-Protocol` and forward it as `x-weechat-totp` during the
WebSocket upgrade. This needs explicit proxy configuration; ordinary reverse
proxying alone does not add TOTP support. Weave connects the same way to a
configured proxy and a newer relay.

The unauthenticated `/api/handshake` response exposes `totp: true` when the
relay requires TOTP. It does not advertise WebSocket TOTP support or proxy
translation. Headers such as `Server` or `Via` cannot establish that the
required translation is configured, so Weave doesn't try to detect proxies to
choose how to send the code.

### Composer and notification preferences

Settings → Behaviour includes “Show only unread”, repeated-link warnings,
notification sounds and terminal input shortcuts. The unread-only view is off by
default, keeps the current buffer visible and hides read buffers, including muted
channels without unread counts. It preserves the saved sidebar order.
The “Mark all as read” button appears when the total unread count exceeds 5,000.
Link warnings check loaded messages in the current buffer; they do not search
older history or fetch links. Warnings are enabled by default. Sound and terminal
shortcuts are off by default.

Before sending multiple lines, Weave shows a preview. You can send separate
messages, join the lines into one message, upload an encrypted paste to the
configured PrivateBin host, or keep editing. Nothing is uploaded until you choose
that action. Buffers that accept multiline input also show the preview, with an
additional choice to send the text as a native multiline message.

Terminal shortcuts apply only in the composer: Ctrl+A/E move to the beginning/end
of the current line, Ctrl+U/K delete to the beginning/end, and Ctrl+W deletes the
previous word. Notification sounds need a user interaction first and may remain
silent when a phone suspends the app.
