# 0016. Interface and texts

The tree window and side panel, how clicks and keys behave, how texts are translated, and how the tree view draws and behaves: a virtual list, a dialog stepping aside, and the virtual list's height during a scrollbar drag.

## Context

Tabs Outliner has one global window; browsers offer side panels, but they belong to one browser window. Some people expect a single click to open a tab, others click to select. The app speaks several languages (today English and German), and browsers' own i18n works with fixed message files and the browser language only.

## Decisions

### Tree window and side panel

- One tree window (a popup window). A second click on the toolbar button brings it to the front; a window the browser restored is reused. Its saved position is used only if enough of it is on a screen. It opens when the browser starts (optional).
- 2026-11-28 (#134): the quick list has a button for each place Tab-Bat shows in, under "Show in Tab-Bat:": "In the Tab-Bat window" and "In the side panel" (Firefox: "In the sidebar"), left out where the browser has no panel for extensions. The panel opens right in the click (`sidePanel.open` with the popup's window, `sidebarAction.open`), since browsers allow it only on a user's gesture; so the icon, through the quick list, reaches the panel too, without a setting of its own for what the icon does.
- 2026-11-28 (#134): the setup has five steps: how Tab-Bat works (with the language), where it lives, how it behaves, the tab strip, and hints. "Where it lives" is the own window (opened at browser start, with docking in Chrome) or the side panel; the side panel only switches the start of the own window off, because no browser lets an extension open its panel by itself, and the setup says how it opens instead. The last step has no settings: the private windows (allowed or how to allow), the storage location (set up in the settings, with the device name), and in Firefox with tabs in containers the container setting. Each choice marks its default. Window labels and colors left the setup: the settings have them, and good defaults cover a first start.
- 2026-11-28 (#133): the toolbar icon opens the quick list by default (the setting "Show the quick list at the toolbar icon"): it is the quicker way to a window, and with its buttons too useful to sit inside the tree window. The tree window stays one step away: it opens when the browser starts, with its own shortcut (Alt+Shift+Q), and from the quick list's buttons at its bottom (since #134 "In the Tab-Bat window" and "In the side panel"), which stay in view however long the list is. Switched off, the icon opens the tree window as before.
- 2026-11-27 (#86): the side panel (Chrome) or sidebar (Firefox) shows the whole tree, as the tree window does, with the archive and the other devices' trees: drawn as a virtual list (below), it opens at once with thousands of entries. It opens at its own window: the window's active tab, or the window's row where the tab is folded away (`panelStart` in `src/lib/tree/navigation.ts`), without unfolding, selecting or remembering a jump; nothing moves where even the window is hidden. Going from the panel to another window takes the panel along (Chrome). The setup shows only in the tree window, so that it does not stand twice on the screen.
- Docking (Chrome only) keeps the tree window at the edge of its screen, and optionally browser windows beside it; only on clear triggers, never while the user moves a window. New windows from Tab-Bat open on Tab-Bat's screen.
- Placement cannot be checked on Wayland or without screen information (Firefox); the README names the workaround.

### Interaction defaults

- Double-click opens or brings to the front by default; a single click selects, like a file manager. Single-click mode is an option; double-click is the mode Tab-Bat is designed and tested for. Enter opens in both.
- A partly open window opens its remaining saved tabs on double-click (optionally only brings it to the front).
- Ctrl+C copies Markdown (sections, windows, tabs with notes); Ctrl+V reads Markdown or a list of addresses back as saved entries. "Copy with structure" adds a code that pastes back losslessly.
- Ctrl while dragging copies (⌥ on a Mac), Shift moves a section heading without its windows.
- Dialogs name the action on their button; destructive entries come last. Every user action is one undo step ([0004](0004-closing-archive-undo.md)).
- Keyboard shortcuts are defined in one place and appear in the help and the settings.
- 2026-12-02 (#157): while a dialog is open, no key goes to the tree behind it, Ctrl+F included; a dialog handles its own keys. The help has its own search at its top (Ctrl+F there): it shows only the parts with a line that holds every word (as the tree's search without "own words"), marks the words, outlines the match Enter or Shift+Enter went to and announces "Match 1 of 5". Esc clears the field first, then closes the help, as in the quick list. Filtering by part keeps the help short in a narrow side panel; hiding the lines without a match inside a part was left out, as it tears lists and the states' table apart.

### Texts and translation

- Texts live in `src/lib/i18n/messages/*.ts`, a block per language and area; TypeScript checks that every language is complete. Plurals are functions. Only the manifest's name, description and toolbar title use `public/_locales`.
- A language setting overrides the browser language. A browser language the app does not offer falls back to English; dates and numbers go through `Intl`.
- One word per thing (`src/lib/i18n/GLOSSARY.md`); a test rejects the words marked as not to use. New texts come in both languages and with the glossary's words.
- User-facing errors go through `explainError` with a next step; raw error messages never reach the UI.

### Behaviors of the tree view

- 2026-11-27 (#80): the tree is a virtual list. The main list, the archive and the other devices' trees are each one flat list of rows (`flatRows` in `src/lib/tree/virtual-rows.ts`, `VirtualTree.svelte`), of which only the rows near the view are in the page; gaps of the estimated height stand for the others. The focused row, the tab stop, the row being renamed, the row of the context menu, a row asked for and the rows being dragged stay in the page wherever they are. It replaced the tree of nested rows, which drew every row (6.5 s and 386 MB for 11,700 rows, every key a long task), after it had been an experiment in Labs since 0.48.13 ([0013](0013-settings-labs.md)); the nested tree and the Labs experiment of skipping windows out of view (`content-visibility`) went with it.
- A dialog steps aside to show an entry: "Show in the tree" in the clean-up closes the dialog without ending it (choice, open groups, mode and scroll position stay), and `TreeClient.reveal` selects the entry, unfolds what hides it (`revealPlan` in `src/lib/tree/navigation.ts`) and scrolls to it, also in the virtual tree. A bar at the bottom offers "Back to clean-up" and "End clean-up"; opening the clean-up from the menu while it waits brings it back. The browser's own window or tab is not brought to the front. When it comes back, the list is made anew from the tree. Other dialogs that list entries can step aside the same way.
- The virtual list keeps its height while the page's scrollbar is dragged: from the press on the scrollbar to the release, each virtual list keeps the height it had at the press, and the gap at its end makes up for rows measured meanwhile (never below 0). Otherwise every change of height moves the thumb away from the pointer (about 160 px in a drag of 600 px on a large list). Browsers that send no `pointerdown` for a press on the scrollbar (overlay scrollbars) keep the old behavior.

### Add link to (the browser's menu on links)

- 2026-12-02 (#143): right-click a link → "Tab-Bat: Add link to ›", in sections each left out when empty: the targets used last (0 to 10, 3 by default), the favorites (windows and tab groups, which can be favorites since then), the windows set to "Open tabs one by one only", "Open windows ›", "Find a target …". A window with groups is a submenu with "(whole window)" first; at most 15 entries on a level, the earlier sections fill it first. The word is "target" ("Ziel"). Which targets and what becomes of a link is pure (`src/lib/tree/link-targets.ts`); the background keeps the menu (`src/lib/background/link-menu.ts`).
- Where the link lands (`linkLanding`): a window open here (not one-by-one, not worked through tab by tab), or an open group in it, gets it opened in the background at its end; every other target gets it as a saved tab at its end. A window open only on another device gets it saved; that device opens it, as every tab added to a window open there. One undo step. In Firefox the container is the one most of the target's tabs are in.
- Chrome builds the menu ahead (no `onShown`), so the background builds it again a second after every saved change and every change of its settings, and only if it changed; Firefox builds it again in `menus.onShown` to mark the targets ⚠ on a private page. Tab-Bat removes only its own entry, never `removeAll` (Firefox's tab strip has an entry of its own).
- "Find a target …" and every question open `quicklist.html?link=<token>` as a small popup window: the quick list in a mode that lists every window and group as a target. The link waits in the background's memory under the token (20 at most) and is gone when the window closes.
- Two settings only, in "New and moved tabs": the menu on or off (on by default) and the number of targets used last. Not done: a shortcut on links, rules per site.

## Rejected alternatives

- Only the current window in the side panel: needed while the nested tree took seconds to draw there; with the virtual list it only hid the rest of the tree (#86).
- Keeping the nested tree beside the virtual one (as a setting or for the side panel): two ways of drawing every row to keep working and testing, for a view that was slower at every size measured (#80).
- Skipping windows out of view (`content-visibility`) instead of a virtual list: every element stays in the page (575,000 for 11,700 rows), and the estimated heights make the scrollbar lag behind the mouse ([PITFALLS](../PITFALLS.md)).
- A private clipboard format: would need special clipboard access.
- The browser's i18n for all texts: no plurals, no language setting.
- A non-modal clean-up dialog moved aside: in a narrow tree window there is no aside. Closing the dialog and starting over: the choice made so far would be lost.
- Measuring every row of the virtual list in idle time beforehand: costs as much as drawing every row once, starts over after a change of width, and new rows still change the height during a drag. Better estimates per kind of row: fewer changes, but every change still moves the thumb. Freezing row positions during the drag: measured rows would overlap or leave holes.
