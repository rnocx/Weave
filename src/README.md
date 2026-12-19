# Browser source

Edit these files, then run `python3 tools/build-web.py` (or `npm run build`).
The script joins them in `manifest.json` order and writes the root `weave.js`.
That generated file is committed so a checkout can still be opened directly
without installing development tools. The website, download and native apps all
use the same bundle; deployment and native builds regenerate it automatically.

| File | Responsibility |
| --- | --- |
| `core.js` | Utilities, storage, deployment defaults, settings, colours and shared state |
| `network.js` | Optional native HTTP/WebSocket hooks with browser transport fallbacks |
| `relay.js` | Credentials, local-network permissions, connections, requests and reconnects |
| `buffers.js` | Buffer models, history loading, filtering and relay event handling |
| `sidebar.js` | Buffer switching, sidebar ordering, read actions, header and composer state |
| `messages.js` | Message rendering, scroll anchors, history paging and search |
| `tool-buffers.js` | Script and fset buffer controls |
| `members.js` | Member lists, sizing and buffer/member menus |
| `irc-tools.js` | Own IRC operator status, UnrealIRCd moderation and local WHOIS results |
| `otr.js` | OTR lock, menu and verification dialog for private IRC chats |
| `composer.js` | Sending, typing notifications, completion and input history |
| `uploads.js` | Upload services, file handling and attachment menus |
| `commands.js` | Quick switcher and command palette |
| `notifications.js` | Notifications, page title and favicon |
| `shell.js` | Screens, connection status, drawers, About and app updates |
| `settings.js` | Settings dialog |
| `pwa.js` | Installation, icons and phone interactions |
| `app.js` | Event wiring, startup and saved login |

This first extraction preserves the existing order and shared lexical scope.
Functions still use the shared `S` state and other declarations across files;
these files are not independent ES modules. Keeping one classic script preserves
`file://` support, the native bridge and the embedded download's CSP hash.
Further refactoring can make those dependencies explicit one feature at a time.

Run `python3 tools/build-web.py --check` to reject a stale bundle. `npm test`
does this before browser tests. `npm run test:macos` builds Debug and Release and
checks their embedded web files. See [development checks](../docs/development.md)
for the live stable/main relay matrix.
