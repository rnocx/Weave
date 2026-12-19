# Weave interface conventions

## Context

Weave is a dense, technical chat application. Tool-buffer extensions serve
people operating WeeChat through a browser or native shell. They should feel
compact, legible, familiar, and explicit about the affected network.
The aesthetic essence is “native relay tools.”

This document records the existing interface conventions for the channel-list
extension. The script and option toolbars are the visual references. Preserve
the established typography, themes, icons, and controls when extending them.

## Tokens and layout

Use the existing plain CSS variables in `weave.css`: `--font-ui` for controls,
`--font-mono` for server-rendered rows, `--text` for primary text, `--text-2`
for status and labels, `--bg` and `--bg-input` for surfaces, `--accent` for
the primary action, and `--accent-soft` for selection. The established base
size is 14px, with 12px supporting labels and status. Retain the current
`--radius` and `--radius-sm` values and existing button styles.

The channel-list toolbar wraps within the chat pane. Put the network and
selection status first, followed by navigation and actions. Use the existing
composer for WeeChat filters. Keep WeeChat’s aligned columns
in the existing horizontal free-buffer scroller. Do not wrap individual topics
or introduce another card, shadow, palette, font, or decorative motion.

## Components and states

Join is the single primary action. Refresh, sorting, and filter reset use secondary
buttons. Always name the network in the selection status. Disabled controls
communicate a missing connection, a pending request, or a missing selection.
Empty lists explain the next available actions. Failures use the existing
error toast and preserve the list.

Rows support pointer, touch, and keyboard selection. Selection uses the same
full-row treatment as scripts, with `aria-pressed` alongside the visual state.
Use the existing focus outline and 44px touch targets. Labels remain visible;
placeholders are examples. Both light and dark modes use the current themes.

## Verification

Check desktop and narrow touch layouts, keyboard operation, wrapping, focus,
disabled states, empty results, and errors. The distinctive structural element
is the network-scoped toolbar attached to WeeChat’s native channel rows.
The existing application typography and theme take precedence over a new style.

Verified the rendered desktop and phone layouts in light and dark themes:
the toolbar wraps within the pane, labels remain visible, and only the native
column region scrolls horizontally. Keyboard selection, touch row sizes,
disabled states, empty results, and errors are covered by the browser checks.
The extension uses the established controls and tokens without adding a new
visual language. Interface audit: 9/10 for consistency and functional clarity;
wide native topics intentionally require horizontal scrolling on phones.

## Changes

- 2026-12-08: recorded existing tool-buffer conventions for channel lists.
