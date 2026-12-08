# 0003. Tree and browser

How the tree is built, and how it stays in step with the browser's windows, tabs and groups.

## Context

- Browser tab and window ids change with every browser session and are reused. The tree has to survive restarts, sync and undo.
- After a browser restart, windows and tabs come back with new ids. After the service worker slept within one session, ids are the same but events may be pending.
- Tabs Outliner showed that a tree of windows, tabs and notes works. Tab-Bat added tab groups, sections and several lists.
- Users move tabs in the tab strip and in Tab-Bat. If both kept their own order, the tree would drift away from what the user sees.

## Decisions

### Node ids and storage

- Every node has its own id (a UUID), independent of browser ids.
- Whether a node is open or saved is not a field: it is open while a browser id is attached (`chromeTabId`, `chromeWindowId`, `chromeGroupId`), saved when it is null.
- Storage is IndexedDB with a schema version. Browser events go through one serial queue; each change is saved before the next event is handled, so the service worker may stop at any time without losing anything. Views get updates over a port.
- Anything tied to the browser (ids, split view, sound) is device-only and never synced or backed up (see [0009](0009-sync-engine.md)).

### Tree model

- Node types: `root`, `window`, `tab`, `group`, `note`, `separator`. What may contain what is defined in one place (`src/lib/tree/rules.ts`): windows only under the root, groups only directly in a window and never nested, tabs only somewhere inside a window (also under tabs and notes), notes and separators anywhere, separators hold nothing.
- Tabs can be nested under tabs. This hierarchy exists only in Tab-Bat; the browser knows a flat strip.
- Sections are not folders: a separator on the top level starts a section, and the windows below it belong to it up to the next separator. Dragging a heading moves its block.
- Several lists (see [0008](0008-lists.md)) share one tree: there is no list node; every top-level entry carries a `listId`, and its children belong to the same list. Entries without one belong to the first list (`main`). Per-list views (list order, sections, archive, quick list, undo) filter the top level by `listId`.
- A new node type or field has to be handled by backup, import, sync and normalization (see [0005](0005-backups-import.md), [0009](0009-sync-engine.md)).

### Recognizing windows

- A new browser session is detected by an empty `storage.session`.
- On a new session, previously open windows are first detached, then paired with the restored ones by their tab addresses. Windows open at shutdown come first, then saved and archived ones. Tab groups are matched by the tabs they contain. Matching is a pure function with tests; changing the threshold changes behaviour for everyone with a large tree.
- The same rule links windows that other programs open (reopen closed window, history), retried for some seconds because tabs arrive one by one. Only windows without an identity of their own (unnamed, only open tabs) are linked automatically; "link open windows" in the menu is a looser manual variant.
- 2026-12-08 (#217): one rule for all of them, `pairWindows` in `src/lib/tree/window-match.ts` (the start's matching, an import's and the menu's linking, a window another program opens). A pair counts if at least half of the telling addresses match, measured against the larger window (new tab pages, `about:blank` and tabs without an address tell nothing; with "loose", one in common is enough), or if all addresses are the same. Its similarity is the shared addresses, each weighted by one over the number of windows that have it, against all addresses of both, so a page open in many windows says little. Identical windows first, then the most similar, then a preferred one (an import's window that was open), then the nearest place on the screen. A pair is linked only when no other free pair of one of its windows comes within a factor of 1.5 of it, unless the rival's other window has the same pages (then either serves, and the order picks one); in doubt there is no link, and the round repeats while a link frees a pair from its rival. When in doubt no link: the open window is added and the saved one stays, so nothing is lost; a wrong link moves tabs into the wrong window and takes a name along. Not taken: the order of the tabs as part of the similarity (left for when trees show it is needed), and the place on the screen deciding between windows that are not twins (maximized windows all share one). Measured only with synthetic cases in the tests: the diagnostic files hold no addresses.
- Waking within the same session trusts tab ids: a tab keeps its node even if its address changed, and links that no event resolves are saved after twice the closing grace period (see [0004](0004-closing-archive-undo.md)).
- The "session seen" marker is set only after the matching is saved.
- An interrupted opening of a saved window (recorded in `storage.session`) is resumed when exactly one window fits.
- 2026-12-04 (#153): after a matched browser start, Tab-Bat checks that the browser's windows stopped changing (see the timing below), lets the marked saved windows take over plain windows that came back late (as the matching does, silently), and opens the windows marked "Open at start" (a window, or the saved windows of a marked section) that are still saved, so a window the browser brought back is not opened twice; a marked window linked to a window with only a new tab is unlinked first and opens, as such a match proves no restore. It closes the browser's empty start window: exactly one normal, non-private window besides Tab-Bat's own in that settled reading, holding only a new tab (then and still just before closing), and only while the tree window or a window opened at start is open, so the browser never loses its last window. The closed window's entry goes (`forgetWindow`), or stays saved with what was saved in it. A window matched with one from before is not spared for that: a lone new tab matches any window that had one, so the match proves no restore, and such a window holds nothing either. Opening needs no setting, the mark is the choice; closing only where its setting is on (off by default, [0013](0013-settings-labs.md)); rules in `src/lib/tree/start-windows.ts`, order in `src/lib/background/browser-start.ts`. A browser start is a worker run that began with `runtime.onStartup`, or with `runtime.onInstalled` "install" (its settings are new and off, so nothing happens; but the test browsers load Tab-Bat anew as an install at each start and never send `onStartup`, so the same code runs there without a test switch); listeners at the top of the background script note it, and the start asks only after waiting for the windows (see the timing below). A new session alone does not tell it: re-enabling Tab-Bat and an update while the browser runs also empty `storage.session`, and send neither event, so they do nothing; an update taken in at the browser's start comes with `onStartup` and counts. Not taken: pausing on disabling (Tab-Bat gets no event when it is disabled, `management.onDisabled` is for other extensions), a version noted at each start (it skipped the real start after an update), and installing a packed build in the test browsers (Chrome installs one only by policy, outside a test profile). Rejected: replacing the browser's start page (extensions cannot), closing new-tab windows opened later, and syncing the mark (each device starts with windows of its own).
- 2026-12-05 (#153): the start's timing. Measured with the test browsers (headless, 8 windows, 39 tabs restored, this machine, 5 runs each and 3 under load from the unit tests): Chrome answers an extension's first `windows.getAll` only once it restored the session, 0.3 s after the worker started (1.4 s once), with all windows and tabs; no window or tab came after it in 12 s of readings every 50 ms. Firefox restores window by window: the windows reach the extension API (once loaded) from 0.5–0.8 s to 1.4–2.0 s after the process started (3.4 s under load), with gaps of up to 1.0 s (1.9 s under load) between two windows; but it starts an extension's background at a browser start only after "sessionstore-windows-restored" (1.5–2.3 s, 3.9 s under load; 0.2–0.6 s after the last window, unless a startup-blocking listener such as `webRequest` wakes it earlier; Tab-Bat has none). So a wait of "two equal readings 300 ms apart" alone would be luck in Firefox, and it is not what holds the start back: the browsers do. The settle stays as a check (two equal readings 250 ms apart, at most 10 s), the fixed second before it is gone, and the empty start window closes as soon as the tree window or the first marked window is open, not after all marked windows; windows that appear after the settled reading (Tab-Bat's, still opening, or the user's) neither become the start window nor keep it. Rejected: a quiet period on `windows.onCreated` (the same as the readings, with events to miss), `sessions` (Chrome's and Firefox's tell recently closed tabs and windows, not the end of a restore), waiting for tabs to load (restored tabs load late or never, by design).

### Order of open tabs

- For open tabs, the browser order wins. On every window sync a pure function keeps the longest increasing run of tabs and moves the others behind their predecessor; trees heal themselves.
- New tabs go under the tab they were opened from, if it is in the same window.
- Optional: Tab-Bat arranges the tab strip after the tree (children follow when dragged), and places a new tab under the current one.

### Unloaded tabs

- 2026-12-07 (#148): Tab-Bat unloads open tabs only when the user asks ("Unload tab", "Unload tabs", "Unload the other tabs") and opens saved windows without loading ("Open without loading", or as the default). It never unloads by itself: Chrome and Firefox have memory savers of their own, and Tab-Bat would compete with them. An unload leaves the active tab of a window loaded (the user sees it; Chrome refuses it in a window in front, Firefox ignores it) and, when more than one tab is asked for, the tabs that play sound, which would fall silent; pinned tabs unload, they keep their place. Only web addresses (http, https) open unloaded, never the tab that comes to the front, a pinned tab or a new tab page (Firefox refuses them). Firefox creates such a tab unloaded with the entry's title; Chrome cannot, so Tab-Bat opens all tabs and unloads each once the browser knows its address, waiting at most five seconds for it (then the page loads); Chrome's unload replaces the tab under a new id, which the entry follows ([PITFALLS](../PITFALLS.md), "Taking a tab id for the tab's whole life"). The setting "When a saved window opens" (`openLoad`) is for windows only, a saved tab opened alone comes to the front and loads, and it travels with the "Clicking and opening" group ([0013](0013-settings-labs.md)). Words: "unloaded" for a tab, "not loaded" for a list ([GLOSSARY](../../src/lib/i18n/GLOSSARY.md)). The unloaded state is of this device only, like sound: not synced, not imported. Rules in `src/lib/tree/discard.ts`. Rejected: unloading after a time without use, with exceptions for pinned tabs, sound or forms (the browsers' memory savers do it), and opening the tabs inactive in batches in Chrome instead of unloading them (they would still all load).

### Tab groups

- Tab groups sync both ways: read from the browser on every window sync; a pure group plan applies groups after move, restore and undo.
- A saved group gets a new browser group when its tabs open; a group that vanishes in the browser stays if it holds saved tabs.
- Pinned tabs cannot be grouped; the user is told. In Firefox, `tabs.group` always gets the window id.

## Rejected alternatives

- Windows inside windows as in Tabs Outliner: sections and merging windows cover it with a flat top level.
- A node per list under the root: much code assumes windows hang directly under the root.
- Matching windows by browser ids across sessions: they are reused.
- The tree as the only authority over tab order: extensions cannot control every move in the tab strip, and Chrome refuses some moves while the mouse is down.
