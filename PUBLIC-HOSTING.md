# Public hosting of Weave

A public Weave site serves the app's files. Each browser connects directly to
its user's WeeChat relay. Settings, drafts and recent uploads are stored on the
user's device; the hosting server does not handle relay passwords or chat.

Users still need to trust the host: whoever serves the files can change the
code. The source and built ZIP let users inspect or host their own copy.

## Hosted files and downloads

Run `deploy/build-public.sh` from the repository root. It creates:

- `deploy/dist/index.html`, `weave.css` and `weave.js` for the hosted site.
- `deploy/dist/weave.zip`, containing a self-contained `index.html` and README.

The download embeds its styles and app script so it can open without access to
neighboring files, including through Android file openers. An editable
`weave-config` JSON block near the top of the HTML sets deployment defaults.
See [download configuration](README.md#configure-a-downloaded-release).

Source checkouts keep deployment defaults in `src/core.js`; regenerate
`weave.js` after editing. GitHub's automatic Source code archives contain these
development sources. Users who want the built release should choose
**weave.zip** from the release assets.

## Public and personal mode

Public mode shows a privacy note and relay-owner checklist. For a new user,
uploads start off and the relay address stays empty unless a relay answers on
the page's own host. Users can choose an upload service in Settings.

Personal mode hides the public guidance and uses the page's host as the initial
relay address. Connection details stays visible in both modes. Saved connection
and upload preferences remain on the device; changing modes does not reset them.

These modes control setup guidance and defaults. Relay authentication works the
same way in both.

## Serve the site

Copy `deploy/dist/*` to the web root and configure `deploy/Caddyfile` or
`deploy/nginx.conf` for your domain. The examples serve only the app files and
ZIP, disable access logging, and set security and cache headers. Their optional
relay proxy blocks can forward `/api` to your own relay on localhost.

Use HTTPS. Keep the supplied `frame-ancestors 'none'`, `no-referrer`, `nosniff`,
HSTS and Permissions-Policy headers. The app's HTML contains the rest of its
content security policy; the download authorizes its embedded script with a
hash. Its JSON configuration can be edited without changing that hash.

`Cache-Control: no-cache` allows cached files to be revalidated. Published builds
also put the release version in script, stylesheet and ZIP URLs. The app refuses
to run in another site's frame when public mode is enabled.

## Relay setup

Users need a reachable WeeChat API relay, a password and TLS suitable for their
browser. For HTTPS-hosted Weave, use `wss://` directly or put a reverse proxy in
front of a localhost relay. Allow the site's origin if origin restrictions are
enabled, and allow the client or proxy address in the relay's IP restrictions.

Private and tailnet addresses may require the browser's local-network permission.
See the [relay-owner checklist](README.md#relay-owner-checklist) for commands and
connection troubleshooting.

## Release workflow

Set `VERSION`, update the changelog, commit and push, then publish a GitHub
release with the matching `v` tag. `.github/workflows/pages.yml` builds the tagged
code, attaches `weave.zip`, downloads it again and compares the bytes. It uploads
the same archive to the webserver and verifies the ZIP and hosted files there.
Drafts, prereleases and ordinary pushes do not deploy. Manual workflow runs only
build and check SSH access.

Configure `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` and
`DEPLOY_KNOWN_HOSTS`. The deployment user needs write access to `/var/www/weave`
over SSH on port 2222, and the server needs `sha256sum`. The workflow needs
`contents: write` to attach the GitHub asset.

Browser tests cover the single-file download, both deployment modes and editing
the configuration without invalidating its script hash. See
[development checks](docs/development.md) for the test commands.
