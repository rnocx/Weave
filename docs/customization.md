# Customization

Settings → Customization takes your own CSS. It applies while you type and is
saved in the browser's local storage, so it is there the next time you open
Weave. The standalone app keeps its own copy. A switch turns the CSS off
without deleting it, and Clear empties the box.

If a rule makes Weave unusable, open the page with `?nocss` at the end of the
address. Weave loads without your CSS and you can fix or clear it in Settings.
The standalone app has no address bar, so keep the rules you try small.

The page's content security policy blocks external `@import` and remote
resources. Custom CSS can restyle the page and nothing else. The text is capped
at 50,000 characters.

## Quick tests

Paste one of these to see the feature work.

```css
:root { --accent: #e0457b; }
.msgs .row { font-size: 16px; line-height: 1.7; }
.buf-row { border-radius: 14px; }
```

Useful hooks are `.msgs .row` (a message), `.buf-row` (a sidebar row),
`.b-name` (a buffer name), `.composer` (the message box), `.sidebar` and
`.nicklist`. Colours and sizes live in variables on `:root`, such as `--bg`,
`--bg-side`, `--text`, `--accent`, `--radius` and `--side-w`. The top of
`weave.css` lists them.

## A custom colour theme

Every built-in theme is a block of variables. To make your own, pick the Weave
theme for the mode you want in Settings → Appearance, then override its
variables. Weave is the base theme and your CSS loads after it, so yours wins.
The other built-in themes use more specific selectors and would override your
block.

```css
:root[data-mode=dark] {
  --theme-accent: #______;  /* buttons, links, focus rings */
  --on-accent:    #______;  /* text on top of the accent */
  --bg:           #______;  /* chat background */
  --bg-side:      #______;  /* sidebar */
  --bg-elev:      #______;  /* menus, dialogs, cards */
  --bg-input:     #______;  /* message box */
  --bg-sunk:      #______;  /* recessed areas */
  --text:         #______;
  --text-2:       #______;  /* secondary text */
  --muted:        #______;  /* timestamps, hints */

  /* The 16 terminal colours that IRC and WeeChat colours use */
  --a0: #______; --a1: #______; --a2: #______; --a3: #______;
  --a4: #______; --a5: #______; --a6: #______; --a7: #______;
  --a8: #______; --a9: #______; --a10:#______; --a11:#______;
  --a12:#______; --a13:#______; --a14:#______; --a15:#______;
}
```

Use `:root[data-mode=light]` for a light version. Most terminal theme files list
their 16 colours in order, so they map straight onto `--a0` to `--a15`.

Weave adjusts those 16 colours for contrast and keeps the result, so reload
the page after changing them. Your theme works but does not appear in the theme
picker, which lists only built-in themes. To share one, share the block.
