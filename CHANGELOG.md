# Changelog

Notable changes to Weave, newest first. Website releases use semantic versions
from VERSION and matching GitHub release tags (for example, v1.0.0).
Older entries are grouped by date. macOS release builds use the same version.

## 1.4.1 — 2026-12-24

### Fixed
- Show who posted an ASCII drawing on phones and other narrow screens. The
  nick and time now sit above its first line, so it no longer looks like part
  of the previous person's message.

## 1.4.0 — 2026-12-22

### Added
- Add a setting, Open at the read marker, under Chat & buffers. It is on by
  default. Turn it off to open a buffer at its latest message.
- Add an optional Next activity button for small screens, under Chat & buffers.
  When the message box is empty it takes the Send button's place and jumps to
  the next unread buffer.
- Add an optional blinking block cursor for the message input in the macOS app.

### Fixed
- Stay at the bottom while reading the latest messages. A redraw, for example
  after a line changed or a setting was toggled, could throw you back to the
  "New" marker. On a busy buffer with an old marker this could happen on every
  new line.
- Stay at the very bottom on desktop, Safari included, when a long message
  arrives or you use Jump to latest.
- Stay at the bottom after a reconnect or a WeeChat upgrade, even when the
  read marker is old.
- Keep your place when scrolled up in a busy buffer, or when the message at the
  top of the view gets hidden.
- Show the @ icon in the sidebar only for buffers set to highlights and private
  messages. Buffers set to Messages no longer get it.
- Stop the accent picker overlapping in Settings on phones.

## 1.3.1 — 2026-12-13

### Added
- Add an optional single-row IRC-style channel titlebar in Compact density.
  Keep the channel name, modes, network and topic inline, with the full topic
  available on hover or tap. Toggle it under Appearance → Layout & text.

### Changed
- Reorganize Settings with a category sidebar on desktop, a full-width category
  list with Back on phones, and search across categories. Keep the existing
  color mode buttons, theme cards and accent swatches in Appearance.

### Fixed
- Keep ASCII art together. Weave used to judge each line alone, so plain, blank
  and box-drawing lines inside a drawing came out as ordinary chat rows with
  gaps. It now treats a burst of lines from one nick, no more than 3 seconds
  apart, as one piece of art when any line has block, box-drawing or braille
  characters, or when three or more lines are mostly symbols. A sentence before
  or after the art stays a normal message.
- Draw art made of letters coloured like their own background, such as the pieces
  the scroll bot plays, as colour blocks. Weave used to show it as chat text and
  its contrast correction made the hidden letters visible.

## 1.3.0 — 2026-12-12

### Added
- Add a Customization section to Settings for your own CSS. It applies as you
  type, is saved in the browser and can be switched off. Loading the page with
  `?nocss` skips it if a rule locks you out. The new customization guide covers
  writing your own colour theme.
- Show the OTR state of private chats with a lock in the header and sidebar,
  with a menu to start or end a session, verify the person and trust their
  fingerprint. It needs WeeChat's native `otr` plugin and its `otr` bar item on
  a bar. Without the item Weave shows "OTR status unknown" and says what to
  add. On a relay with no `otr` command, such as stable WeeChat 4.10, the lock
  stays hidden. The README has the details.

### Changed
- Open a network's options with right-click or long-press on its name. The
  + and ⋯ buttons are gone, and Join a channel moved into that menu. The
  unread count on a network now lines up with the counts on its channels.
- Let the sidebar get as narrow as 140px, and size the message box buttons,
  nick label and sidebar status bar from the text size and compact layout.

## 1.2.9 — 2026-12-10

### Fixed
- Show toasts just below the top bar on phones instead of at the bottom, where
  they covered new messages. The menu button stays reachable, and the
  reconnecting banner keeps the top slot with toasts stacked under it.

## 1.2.8 — 2026-12-09

### Added
- Browse the channels on each IRC network from a channel browser, with refresh,
  sort by name or user count, and a filter you can reset.

### Fixed
- Show toasts and the reconnecting banner at the bottom on phones, so they stop
  covering the menu button.
- Keep buffer notify settings in sync with WeeChat.
- Show the WeeChat version below the application name in the sidebar.
- Keep sidebar clicks working while buffers update live.
- Tighten the composer spacing and keep IRC art intact.

## 1.2.7 — 2026-12-04

### Fixed
- Preserve underline and other supported text attributes in WeeChat's offline
  and away nickname color options, including `_9` for underlined color 9.

### Changed
- Show “(away)” in the member list for away users, without adding away labels
  to their chat messages.

## 1.2.6 — 2026-12-04

### Added
- Android app sharing the web UI, with Keystore-backed passwords, native
  notifications, document picking, link sharing, and system Back handling.
  Includes Debug/Release APK builds, packaging checks and emulator tests.
  Includes native HTTP/WebSocket networking, optional plain relays, and uploads
  and encrypted pastes without server CORS requirements. TLS certificates are
  validated; background notifications remain best-effort.
- Honour WeeChat's `nicklist_away` colour for away members and
  `chat_nick_offline` for nicknames in channel history, including `/me` actions,
  when `weechat.look.color_nick_offline` is enabled. Update colours as members
  join, leave, change nick or return from away, and follow configuration changes.

### Fixed
- Keep “Retry now” on one line inside the reconnecting banner on narrow screens.
- Handle WeeChat's `buffer_line_removed` events so shrinking `/fset`, `/script`
  and other free-content buffers discard stale rows and selected scripts.
  Keep row counts consistent when positions are removed, reused or updated.
- Use `VERSION` for macOS release metadata and version labels. Debug builds show
  development in both About panels and connection details. Validate release tags
  against `VERSION` and check native builds on version-tag pushes.
- Remove expired recent-upload records from this device automatically, including
  while Settings stays open or the app resumes. Add “Remove from list” with Undo;
  hosted files and their Delete/Manage actions stay separate. Record expiry for
  new Jirafeau uploads and keep older entries with unknown expiry.
- Give the single-file download an editable configuration block for public or
  personal mode and upload defaults. Configuration edits keep the app's script
  security hash intact. Remove unused JavaScript and CSS copies from the ZIP.
- Attach the built `weave.zip` to GitHub releases and verify it matches the
  archive uploaded to the website. Include download-specific instructions and
  distinguish the built app from GitHub's development source archives.

## 1.2.5 — 2026-11-29

### Added
- Connection details show the page scheme, crypto availability and login stages,
  with copy controls that omit relay addresses and credentials.
- UnrealIRCd moderation tools gated by your own per-network user mode `+o`,
  with WHOIS, KILL, temporary GLINE and GLINE removal. Commands are reviewed
  and operator status is checked again before sending.
- WHOIS replies appear in their originating Weave buffer as well as WeeChat's
  configured destination, without changing global reply routing.
- Optional “Show only unread” view in Settings, keeping the current buffer visible.
- Repeated-link review against loaded buffer history, with a setting to disable it.
- Optional notification tone and terminal-style editing shortcuts for the composer.
- Multiline message preview with separate-line, joined-message and encrypted-paste
  choices. Buffers with native multiline support also offer that sending mode.
- Repeatable checks against the latest stable WeeChat release and upstream `main`,
  plus browser tests and macOS Debug/Release builds in CI.

### Changed
- Compact density tightens buffer and member rows and the gaps between groups,
  including the macOS sidebar. Phone rows keep larger touch targets.
- Replace the four text-size buttons with a live 10–20 pixel slider, affecting
  chat, buffer and member lists. Existing saved sizes are preserved.
- Fit the chat nick column to displayed names, capped at 160 pixels, and size the
  timestamp column for the selected text size and clock format.
- Show the sidebar’s “Mark all as read” button only above 5,000 unread messages.
- Split maintained JavaScript into files under `src/`, with a deterministic
  generator for the shared `weave.js`. Deployment and Xcode builds regenerate it.

### Fixed
- Keep long clipboard pastes in the composer instead of uploading automatically.
  Sending opens the multiline review, including buffers with native multiline
  support; PrivateBin uploads require an explicit choice.

## 1.2.4 — 2026-11-28

### Added
- Support newer relay history counts and visible-message pagination while
  retaining filtered lines between messages. Keep raw-line pagination for stable
  relays without those fields.
- Reorder whole networks in the sidebar by dragging their headings or using
  Move network up/down from their menus. Touch devices have a visible network
  menu button. Save network and channel order on the current device, with
  separate reset actions; WeeChat's buffer order stays unchanged.

### Fixed
- Refresh cached history on development relays' `buffer_lines_filtered` events,
  including rule changes that leave the per-buffer filter switch enabled.
  Defer inactive buffers until opened and repeat refreshes if filters change
  while a request is pending.
- Handle multiple nick prefixes in member grouping and moderation menus.
- Place read markers when nothing has been read or the last-read line is absent
  from loaded history, using the newer relay flag when available.
- Give local-network permission prompts time during initial relay connections,
  ask for a Connect tap when permission is needed before automatic login, and
  explain how to allow blocked access in browser site settings.
- Relay proxy examples close short HTTP connections after each response while
  preserving WebSockets, avoiding authentication-timeout messages from idle
  handshake connections. Deployment templates include opt-in relay blocks.
- The eye button toggles WeeChat's filters in the current buffer with
  `/filter toggle @` and refreshes loaded history on 4.10.5. Settings separately
  reads and changes the global `irc.look.smart_filter` option, following changes
  from other clients. Remove local smart-filter preferences and overrides;
  message visibility follows WeeChat's display flags.
- The eye icon reflects WeeChat's actual per-buffer filter switch, including
  on 4.10.5 and in empty buffers. Refresh the active buffer's state and history
  when filtering changes in another client.

## 1.2.3 — 2026-11-27

### Added
- Settings → About has Check for updates and Refresh app controls for installed
  apps and browser tabs. Refresh downloads the app files before reloading and
  keeps settings and saved drafts. Failed downloads leave the current app open.

### Changed
- Public builds include the release version in stylesheet and script URLs so
  a new release loads fresh assets even when older files are cached.

## 1.2.1 — 2026-11-27

### Changed
- Compact density uses tighter line spacing and smaller gaps between message
  groups, including stacked messages on phones. Text size stays the same.

### Fixed
- Installed iPhone web apps no longer use the translucent status-bar mode that
  could blur the header and leave an oversized gap below the composer. The
  page background follows the theme, and the composer has a smaller bottom inset.
- Loading older history keeps the visible message in place. Returning to the
  latest messages while a history request is pending keeps following new messages.
- Touch devices use actual message heights instead of off-screen estimates,
  and the history loading indicator keeps the same height as its button.

## 1.2.0 — 2026-11-26

### Added
- Script buffer toolbar for loading, unloading, reloading, autoload, holds,
  installation, and removal. Select rows by mouse, touch, or keyboard. Confirm
  before installing, removing, or enabling downloads.
- Appearance setting to replace private message initials with person outlines
  in the buffer list.
- Resizable member list that remembers its width. Double-click the resize
  handle to fit the longest nickname again.

### Fixed
- Release deployment checks and replaces `weave.zip` before uploading the
  website, then verifies all four files on the server. The download URL includes
  the release version so browsers don't reuse an older cached ZIP.
- TOTP login text now describes upstream support and older relays behind a
  proxy configured to translate WebSocket TOTP codes.
- Typing notifications accept upstream WeeChat's event names as well as the
  original experimental names.
- Settings and documentation give the typing requirement as WeeChat 5.0.0
  development builds with relay typing support, rather than relay API 0.8.0.

## 1.1.0 — 2026-11-12

### Added
- **Typing notifications.** A label above the message box says who is typing in
  the open channel, and your own typing is sent to WeeChat while you write.
  Needs relay API 0.8.0 or newer. On older relays Weave gives up after the
  first 404. Settings → Behaviour has a switch, on by default.
- **Experimental TOTP login** for relays running the totp-websocket branch of
  WeeChat. Tick TOTP on the connection form and enter the six-digit code beside
  the password. It needs TLS, and codes are never saved.

### Fixed
- Flipping a switch in Settings could scroll the dialog off screen. The next
  click then closed it and left the page blurred.

## 1.0.0 — 2026-11-09

### Added
- Configurable PrivateBin paste guard for messages longer than seven lines.
- GitHub repository link in the landing-page footer.
- Website release version in Settings → About.
- Deployment over SSH on port 2222 when a stable GitHub release is published,
  with version-tag validation and manual checks that do not upload files.

### Changed
- Removed letter avatars from the member list while retaining nick colors,
  role prefixes, and away indicators.
- Improved paste-upload connection error messages.
- Downloadable HTML includes its styles and script for local opening on Android.

## 2026-10-25

### Added
- **Notification level per buffer**, in the buffer menu: all messages, mentions
  only, or mute. With "mentions only", ordinary messages don't count as unread
  or notify; highlights and private messages still do. The sidebar shows an @
  for mentions-only buffers and a crossed-out bell for muted ones.
- **Message menu** (right-click, or long-press on touch screens): reply to the
  sender (in channels), quote the message on its own line above your text,
  copy its text, copy its links. Right-clicking a link or selected text still
  opens the normal menu.

### Changed
- Buffers muted on 2026-10-24 keep their setting as "mute".

## 2026-10-24

### Added
- **Mute** a buffer from its menu: no notifications and no unread or mention
  counts. Stored in the browser, like pins.
- **Dismiss notifications**: in-app notifications have a × button, and a
  buffer's notifications (in-app and system) are cleared when you open it or
  come back to it.
- **Command palette** (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>,
  or type `/` in an empty message box): the relay's own command list, with
  descriptions and arguments from WeeChat 4.9's `/help`. <kbd>Enter</kbd>
  inserts the command, <kbd>Shift</kbd>+<kbd>Enter</kbd> shows its full help.
- Mac app: the remembered password is kept in the **macOS Keychain**. A
  password saved by an earlier version is moved there on first launch.
- Mac app: **self-signed relay certificates** are trusted on first use. The
  app shows the certificate's SHA-256 fingerprint once, remembers it per host
  and port, and warns if it changes. File → Forget Trusted Certificates
  resets this.
- Mac app: Go → Command Palette… (⇧⌘P).
- Web: an optional `window.__weaveSecrets` hook lets a host app store the
  remembered password somewhere safer than `localStorage`.

## 2026-10-21

### Added
- Resizable sidebar: drag its edge, double-click the edge to reset.

## 2026-09-29 – 2026-10-21

### Added
- **Mac app** (`macos/`): a native shell around the same three files, with
  system notifications, a Dock badge, native menus and shortcuts, a
  translucent sidebar, and the macOS accent colour. Closing the window keeps
  the connection running.
- **Public hosting**: `CONFIG.mode: 'public'`, `deploy/build-public.sh`, and
  Caddy and nginx configs that serve only the app's files with no request
  logs. In public mode the connect form detects a relay at the page's own
  address, uploads start off, and the connect screen shows a privacy note and
  the relay-owner checklist. A `weave.zip` download is offered for
  self-hosting.
- **Colour themes**: separate theme choices for dark mode (Weave, Solarized,
  Gruvbox, Catppuccin Mocha, Nord, Dracula, Monokai, Tokyo Night, One Dark,
  Glacier) and light mode (Weave, Solarized, Gruvbox, Catppuccin Latte).

## 2026-09-28 – 2026-09-29

### Added
- File uploads to **tmpfiles.org** and **Filebin**, alongside Jirafeau and
  Litterbox.

## Up to 2026-09-28

The first version, built up as a single `index.html` and then split into
`index.html`, `weave.css` and `weave.js`, with a Content-Security-Policy that
allows only Weave's own script.

### Added
- Chat over WeeChat's API relay (WeeChat ≥ 4.0) with hashed authentication,
  automatic reconnect, dead-connection detection, and clear errors for wrong
  passwords and clock drift.
- Sidebar grouped by IRC server with unread and mention badges, pinning and
  reordering, "Mark all as read", and a quick switcher
  (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd>).
- Search within a buffer, server-side tab completion, input history, drafts,
  multi-line input with paste confirmation, and infinite scroll-back.
- Member list with ranks and a nick menu; WeeChat colours, highlights,
  day separators and an unread marker.
- WeeChat's tool buffers (`/fset`, `/script`, …) with their own keys, and an
  fset toolbar for touch screens.
- Read-state sync with WeeChat's hotlist and read marker.
- Desktop notifications and an unread count in the title and favicon.
- File uploads to Jirafeau and Litterbox, with optional inline media previews.
- Phone layout, installable web app, and setup notes for Tailscale Serve.
- Performance work for large accounts: lighter startup, windowed rendering,
  cheaper member-list updates.
