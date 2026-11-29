# Weave @VERSION@

This is the ready-to-use release. Extract the ZIP and open `index.html` in a
browser with JavaScript enabled, or serve it from your own web server. All app
styles and code are inside the HTML; no neighboring JS or CSS files are needed.

## Change public or personal mode

Open `index.html` in a text editor and find `id="weave-config"` near the top:

```html
<script id="weave-config" type="application/json">
{
  "mode": "public",
  "uploadBackend": "off",
  "uploadUrl": "",
  "uploadTime": "day"
}
</script>
```

Change `"mode": "public"` to `"mode": "personal"`, save the file and reload it.
Personal mode hides the public privacy note and relay-owner checklist, and uses
the page's host as the initial relay address. Public mode keeps the connection
form empty unless it detects a relay on the page's own host. Connection details
stays visible in both modes. Saved connection settings remain in place.

Use double quotes and valid JSON, without comments or trailing commas. Edit this
configuration block only; changing the embedded application script invalidates
its security hash and prevents it from running. The release version is set by
the build and is not an editable setting.

## Upload defaults

Uploads start off. To set Jirafeau defaults for a personal copy, use:

```json
{
  "mode": "personal",
  "uploadBackend": "jirafeau",
  "uploadUrl": "https://files.example.com/",
  "uploadTime": "day"
}
```

Other upload backends are `litterbox`, `tmpfiles` and `filebin`. Users can change
upload preferences in Settings. Existing saved settings take precedence over
these defaults. Public mode always starts with uploads off for new users.
Do not put passwords or other secrets in this block: anyone with the file can
read it.

## Recent uploads

Settings removes entries when their recorded expiry passes. Older records with
unknown expiry stay until you remove them. **Remove from list** only forgets the
entry on this device, with Undo available for eight seconds. Use **Delete…** or
**Manage…** to delete a hosted file through its service.

## Connection help

Connect directly to your WeeChat API relay. Local-file connections and uploads
remain subject to browser permissions and security rules. If a connection fails,
expand Connection details after trying Connect and copy the report. It omits
relay addresses, passwords and TOTP codes.

For setup instructions and source code, see [Weave on GitHub](https://github.com/rnocx/Weave).
Download `weave.zip` from a GitHub release for the built app. GitHub's automatic
Source code archives contain the development sources and defaults.
