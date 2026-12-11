# 0002. Private data

What private windows and private lists may reach, and the only ways their entries cross into a normal list. How private lists are sealed and left is in [0011](0011-private-lists.md).

## Context

- Tab-Bat sees private (incognito) windows if the user allows it. Their whole point is that nothing about them is kept. Tab-Bat stores, syncs, backs up, logs and indexes a lot, and each of these is a way for private data to leak.
- Browsers cannot move tabs between private and normal windows, and Chrome cannot show an extension's own pages in a private window when the extension runs "spanning".
- Every review found entries that moved between a private and a normal list on a path nobody thought of as a privacy path: undo, repair, import, sync, a fallback. A rule "only the confirmed move crosses" that was written down but enforced nowhere did not hold.

## Decisions

### What "private" means

- `src/lib/tree/private-list.ts` is the only place that decides privacy. It names three senses: never stored (`neverStored`: the private windows), opens privately (`opensPrivately`: the private windows, and a private list set to open privately), kept private (`keptPrivate`: the private windows and every private list, also one whose windows are normal windows, sealed with its own key).
- The rules below use "kept private" unless they say otherwise.

### Where private data never goes

- What comes from private windows never reaches the database, sync or storage locations, backups, exports, the diagnostic log, the page search, caches or the browser's own stores (the address bar search leaves them out). Only an explicit action of the user changes that: taking private windows into a list, a private list that opens privately, or one link or page added from a private window to a list outside the private windows (a private target list seals it with its key) with "Tab-Bat: Add link to ›" (since 2026-12-02, #143) or "Tab-Bat: Add this page to ›" (since 2026-12-10, #214) after the yes to the question, in the open Tab-Bat window or side panel, else in the small window (see "Moving between private and normal" below). Only that link's or page's address and title cross, as one tab in the chosen target. The question's text (`linkMenu.askText`) holds for a normal and a private target alike.
- 2026-12-10 (#214): the privacy statement (docs/PRIVACY.md, PRIVACY.de.md), the help (private windows and what is stored), FEATURES, the website's features page and the AMO privacy policy field name this third way too. Before, they listed only the first two, though "Add link to" already crossed after the question.
- Every new place that stores or sends something checks this. A test feeds private browser events against fakes of all sinks and expects them to stay empty; reviews keep an inventory of all sinks.
- Diagnostic log entries go through `scrubPrivate`, which replaces identifiers of private nodes, windows and tabs.
- Icons: a tab's icon comes from its site only if its list is not kept private, or if the list is kept private, does not open privately, and the tab is open (the browser has loaded the page then anyway). `iconFromSite` in `src/lib/favicon.ts` decides it, for the tree, the quick list and the read-only lists of other devices. Otherwise only the browser's icon store (Chrome's favicon API, no network) or an icon that needs no network (`data:`, `blob:`); without one, the neutral icon. Firefox has no icon store: saved tabs of private lists show the neutral icon until they are open.
- Page search: no tab of a list kept private is read. `pageTextAllowed` in `src/lib/page-text.ts` decides it from the tab's entry in the tree; a tab the tree does not know is not read. It is asked in the queue, after the tab's entry exists, and again after the browser gave the text, before it is stored. Pages of private lists are found by title, address and note only.
- What the page search kept for the addresses of a private list's tabs goes when the lists change (a list made private, here or elsewhere) and at the start, also where a normal list holds the same address: who read it is not known. The regular tidying up keeps only the texts of addresses that a tab in a normal list has. An address that a normal list and a private list both have is read again from the normal list's tab and found for both. Making a list public does not bring texts back; its pages are read when they load next.

### The private windows

- Private windows are the special list `private` ("Private windows") with the full feature set (nesting, notes, names, groups, drag, undo), kept only in memory and in `storage.session` (memory only, gone with the browser) so they survive the service worker sleeping. Closing one removes it entirely.
- A private list can open its windows privately (`openPrivately`): the way to carry private windows across one's own devices (see [0011](0011-private-lists.md)). New private windows go to the chosen default private list.
- When a list is deleted or left, its open private windows go to "Private windows".

### What opens in a private window

- A tab that goes into a private window never opens as one of Tab-Bat's own pages. Only web pages (and local files in Chrome) open there; any other entry stays saved in its list, and a notice names it. So `view-source:`, `data:`, most browser pages and other extensions' pages of such lists cannot be opened from Tab-Bat. If the browser puts such a tab into another window than asked, it is closed at once and the entry stays where it was. A window whose kind cannot be told counts as private.
- Entries of a read-only list that opens privately open only in a new private window and are not copied into another list.
- When a list stops opening privately, by any path and on any device, its open windows close, saved in it, with a notice. That includes a normal window still in the list from before "open privately" was switched on (saved first).

### One writer for an entry's list

- An entry that exists before and after a step and whose list changes between kept private and normal is a crossing. Saving (`Commit.flush`, and saving with parked lists) refuses every crossing unless the step carries the mark of a named path (`CrossingPath` in `src/lib/background/commit.ts`). Each path sets its mark in one place: the confirmed move between private and normal windows, a move the user makes in the tree or in the browser, taking open windows into a list, a list leaving (its windows go to the default list), and undo or redo of a step that crossed with that mark.
- A new path that has to cross needs its own mark; without it, its test shows the entry not moving.
- A refused entry goes back into its old list, saved: to the top level, below its old parent if that is still there, or into a new "Found again" window. Nothing is deleted. The diagnostic log notes the kind of step only, never ids.
- New and deleted entries are not crossings: copies (import, "keep its tabs") are judged where they are made.

### Moving between private and normal

- Between private and normal windows, entries move only by an explicit, confirmed move (closed, moved, reopened as the other kind). The background refuses such a move without `reopen` in the message. A move of a mixed selection closes and opens again only the entries whose windows change between private and normal (`movesIntoList`); the others move as with a normal drop, and those already in the list are not touched (since 2026-12-03, #174).
- Moving or copying entries out of a list kept private into any other list asks first: "leaves the private list X", stored and synced with the list they go to, without X's key. One function decides which lists a move leaves (`privateListsLeft`). The background refuses the move or copy without the user's yes (`leave` in the message): a view path that forgets to ask leaves the entries where they are. The same question comes before a paste of what was copied out of a private list in the tree view ([0016](0016-interface.md)), and before an undo or redo that would take entries out of one ([0004](0004-closing-archive-undo.md)); the background refuses such an undo or redo without `leave` (since 2026-12-03, #174).
- Going into the private windows is not leaving in this sense: nothing is stored there. That move keeps its own question (saved entries become ones kept nowhere).
- A move with several reasons (between private and normal windows, into the private windows, out of a private list) asks once, with all of them in one dialog.
- "Understood, do not ask again" switches the question about leaving a private list off; the settings switch it on again (page "Settings", section "Private windows"). This does not apply to the question about moving between private and normal windows.
- Merging windows does not go between private and normal windows; such windows stay as they are.
- "Take the open windows into this list", deleting a list (its open windows move to another list) and leaving a list have questions of their own and do not go through this one.
- 2026-12-02 (#143): a link added through "Tab-Bat: Add link to ›" in the browser's menu comes from the page it is on: a private window's (or a tab the browser does not name) is private, a tab of a private list is in that list. It goes into a list it would leave (`privateListsLeft`) only after the question in Tab-Bat's small window, always, also when "do not ask again" is set: the menu itself cannot ask, and the background refuses the add without `leave`. The browser's menu offers no target of a list kept private (Chrome builds it ahead, the same in every window, like the address bar search); those are found through "Find a target …". The targets used last are kept on this device only and only for normal lists, and a notice names a target only if its list is not kept private.
- 2026-12-11 (#302, #307): moving a tab or group to a target ("Move ›" in the tree, "Tab-Bat: Move this tab to ›" on a page) follows the rules of a drop there: between private and normal windows only with `reopen`, out of a private list only with `leave`, from a list that opens privately into the private windows only after the yes (`moveCrossing`, the same as the tree's question). The tree asks as for a drop (with its "do not ask again"); the browser's menu asks in the small window, always, and the background refuses the move without the answers (`asksMove`, `moveEntry`). A move out of a private window crosses as every such move does: closed there, opened again as a normal tab, its history left behind. Its target joins the targets used last only if its list is not kept private, and the notice names it only then; the private windows' entries never go there.
- 2026-12-10 (#214): "Tab-Bat: Add this page to ›" follows the same rules for the page itself: a page in a private window (or a tab the browser does not name) is private, one of a private list's tab is in that list, and it goes into a list it would leave only after the question in the small window. Until then its address and title stay in the background's memory under the token, and nothing of it reaches the tree, the log or the targets used last.
- 2026-12-11 (#306): the question of the browser's menus goes to an open view instead of the small window (decision 0016). The view gets only the token (`link-question`); what the question is about comes as for the small window (`link-ask`, answered with `link`), from the background's memory to the view's, and stays there: the view's queue of questions is memory only, the token is no field the diagnostic log keeps, and the handover logs only an error's kind. The background decides as before; the view's yes is the small window's, and a view that closes (its connection ends) counts as no for every question it holds (`viewClosed`, after what it sent before, in the queue). A target gone by the answer hands the link to the small window to pick another, without its question.

## Rejected alternatives

- Leaving private windows out of Tab-Bat entirely (an early version did): users wanted to organize them while they are open.
- A check on every path that changes a list id: that is what failed three reviews in a row. Refusing the whole step instead of the crossing entry: other changes in it would be lost.
- Treating a drag as explicit enough to leave a private list: a drag or Ctrl+drag is easily made into the wrong list, and nothing shows that the entries lose the protection of the key.
- A confirmation before opening a read-only private list's entries in a normal window: one wrong click puts the address into the browser's history.
- Leaving the private windows open when a list stops opening privately: every page opened in them later would be saved as if from a normal window, and for a list made public, unsealed.
- Site icons for private lists that open in normal windows, or an icon cache of Tab-Bat's own: saved entries would tell sites when the list is viewed, or be kept in one more place.
- Searching the page text of private lists that open in normal windows, or keeping page texts per list sealed with the list's key: two meanings of "private" for the page search, or a second store of private content beside the list.
