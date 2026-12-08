# 0004. Closing, archive and undo

What closing a window keeps, how the archive is bounded without deleting what the user kept, and how undo works.

## Context

- A window closed in the browser can mean "done with it", "keep it for later" or "the browser is shutting down". Chrome reports every window as removed when it quits.
- Almost every action in Tab-Bat can destroy something. Undo is the main safety net besides backups.
- Chrome stops a quiet service worker after 30 seconds (a tree view keeps it awake while open; without one, nothing does). Undo steps kept only in memory were then gone without a word, and deleting a single entry has no other net.

## Decisions

### Closing and saving

- Closed in the browser, a window is only marked (`closingSince`). If the browser still runs after a grace period of two seconds (`WINDOW_CLOSE_GRACE_MS`), the user closed it; otherwise the next start matches it again (see [0003](0003-tree-and-browser.md)).
- A window the user closed: a named, favourite or locked window, and one marked "Open at start" by itself or as a window of a marked section (`staysWhenClosed` in `src/lib/tree/start-windows.ts`; 2026-12-07, #227: the section's mark promises its windows at every start, so closing one must not send it to the archive), stays saved with all its tabs; an unnamed one goes to the archive; open tabs of a window that also holds saved entries go to the archive as their own window, the saved entries stay. A window opened from the archive is the exception below.
- 2026-12-04 (#152): a window opened from the archive (one tab or all) remembers what it held there (`fromArchive`, a print of its list and entries, of this device only; `src/lib/tree/ghost.ts`). While it still holds just that and nothing kept (`isKeptEntry`, a name, star or lock), it shows "From archive" and a dashed frame; a tab of it closed in the browser stays a saved entry, and when the window closes in the browser (also at a start where it is not restored, or on waking with it gone) it goes back to the top of the archive whole. Another tab, a tab taken out or a move to another list end this by what the window holds, so an undo of such a change brings it back; a move in the tree ends it outright. "Keep in the list" (the mark or the context menu) and every "Close and keep" (window, tab, the other tabs, all windows; also the close of a move between private and normal windows) keep it: closed, it stays whole as a saved window like a named one, the tabs never opened included. With the list's archive set to none meanwhile, it stays whole as a saved window. 2026-12-07 (#234): a window worked through tab by tab (`nextOnClose`) is no ghost: a closed tab goes there as in any such window, instead of staying saved to be picked again; "Close and keep" on a tab group of it keeps it like every other "Close and keep". Rejected: opening the tab in a new window and leaving the archived one alone (the archive would no longer be only what was closed); "Close and keep" sending it back to the archive (where pruning could delete it, against the word "keep"); "Keep" keeping only the saved entries and archiving the open tab (the user asked to keep the window).
- 2026-12-08 (#250): in a window worked through tab by tab (`nextOnClose`), the next saved tab opens only when the tabs that go were the window's last open ones, in a tab group or below another tab included (`nextAfterClosing` and `nextBeforeDeleting` in `src/lib/background/browser-actions/next-plan.ts`). A tab the page or the user opened beside the current one just closes, or is deleted, and nothing opens. So a next tab only ever comes when closing the last tab took the window along: it keeps its grace and opens the window again with the next (`reopenWithNext`); deleting the last open tabs in Tab-Bat opens the next first, so that the window stays. Closing the window with all its tabs at once opens nothing, as before. Rejected: a next tab for every closed tab (a tab the page opened came to the front, was closed, and the next opened beside the current one, so two stayed open); ignoring tabs with an opener in the window (a page's tab the user keeps open would then bring a second one too).
- A tab with a star or a note stays saved when it or its window is closed. The clean-up "keep" mark does not count.
- Tab-Bat's own "close" keeps the entry saved; "delete" removes it (and closes it if open). Children of a deleted tab move up; with Shift the whole subtree goes.
- When a window closes, each tab records whether it was open, so a saved window can reopen just those.
- "Close the other tabs and keep them" closes every open tab of the window that is not selected, pinned ones too, and keeps them saved; a saved pinned tab opens pinned again. Not offered in the private windows, where nothing is kept. (2026-11-29, #138: unlike the browser's own "Close other tabs", which leaves pinned tabs open; leaving a tab that is not selected open only because it is pinned would confuse.)

### The archive

- The archive belongs to its list and keeps the last N closed windows; N is a property of the list that travels with it (all, a number, or none). It is not a setting of the device, so devices with different limits do not prune each other's archive. Closing a window prunes only its own list's archive.
- Kept windows are never pruned and do not count toward the archive size: a window with a name, a star or "open tabs one by one only", or one holding a note, a separator or a tab with a note or a star (`isKeptEntry` in `src/lib/tree/archive.ts`: a separator, like a note, was put there by the user; an archived window holds only what was open). Naming, starring or locking an archived window takes it out of the archive.
- A smaller archive asks first and deletes on a device only after that device's own pinned backup is stored, as one step to undo. Made here, it is refused if the backup fails; from another device, the previous size is put back as the newer change. So while one device cannot take backups, a smaller archive size can bounce back on the others.
- An import brings archived windows beyond the list's archive size in as saved windows, and says so; a list created from a file keeps the file's archive size.

### The clean-up

- The clean-up of old tabs (the dialog under ⋯ and the periodic suggestion, both from `cleanupCandidates` in `src/lib/tree/cleanup.ts`) never suggests a tab with a note or a favorite mark (`isKeptEntry`), and never deletes a favorite window as a whole: like the archive, it does not take what the user chose to keep. Its other old tabs can still be suggested. (2026-11-29, #137: before, marked tabs were listed like any other, while the help said they always stay; the rule follows the help and the no-data-loss principle rather than leaving the user to look before deleting.)

### Undo steps

- Every tree change records the previous version of the nodes it touches and their version and list right after it. Undo restores them, repairs links and then reconciles with the browser. What a step closed is reopened at its place.
- One user action is one step, also for batches, imports and "delete all"; side effects (a window that empties, a last tab closing) do not create their own steps. Actions that undo cannot cover need a confirmation and a backup first.
- Undo never removes open nodes. An undo is itself a step that goes onto the redo stack; any new step clears redo.
- At most the last 30 steps per stack (`UNDO_STEPS_KEPT` in `src/lib/background/commit.ts`).
- Changes that come in through sync have no undo step; undoing an own action is itself a change that syncs.

### Undo applies to the entries as they are

- Of a node still there, undo and redo put back only the fields the step changed; every other field stays as it is now. A node the step made or removed, or one gone since, gets its whole earlier version (or goes).
- Undo changes an entry's list only to take back the step's own move. Every other entry stays in, or goes back into, the list it is in now: where it was before the undo, or a "Found again" window of that list. A node that comes back from nothing into a window that is in another list now goes into its own list.
- Of a tab that is still open, undo keeps what the browser decides: address, title, icon, pinned, in front.
- Undo after a change from elsewhere to the same field takes back the step's value over the one from elsewhere; that is what undo is for.
- 2026-12-03 (#174): a move between private and normal windows (closed, moved, opened again as the other kind; `moveAcross`) is part of the step of the move it belongs to, so that a mixed selection (normal windows and private ones, dropped or sent to a list) is one step and its normal entries can be taken back as with any move. The step names what it opened again (`close`) and what was open before (`reopen`): undo closes the former first, saved where they are (save before close: one that cannot open again stays saved in its list), puts the entries back into their lists (the crossing back carries the mark `undo-of-crossing`, allowed only for a step that crossed itself), and opens the latter again in their old kind of window. Such a step touches a list kept private, so it and its undo stay in memory only (below). Taking back a step (undo, and redo of an undo) that would take entries out of a list kept private, for example the undo of a move of a normal window into a private list, asks the question of a move out of it (0002) with the same setting: the background tells the views which lists the next undo and redo would leave (`privateListsUndoLeaves`, in `undo-state`) and refuses either without `leave`. Rejected: not offering such an undo (the entry would be stuck in the private list without a way back but a new move, which asks the same), and asking nothing (undo would expose the entry again without the yes a move needs).
- 2026-12-03 (#181): the yes to such an undo or redo counts, also for a step that did not cross itself (a list made private after it, here or on another device): the view sends the lists the question named (`leave`), the background goes on only if the step leaves no other list (another step may be the latest by then), and the crossing carries the mark `confirmed-undo`. The question and the mark are both decided by `leavesOf`, so the guard of the save cannot refuse what was asked and agreed. The views are told what undo and redo leave again when the lists kept private change, so the first undo asks. Rejected: not asking for a step that did not cross (the entry would stay in the private list while the notice says "Undone").

### Undo steps across sleeping and lists

- After every save, the last undo and redo steps also go into the session's memory (`storage.session`, `src/lib/background/undo-session.ts`). It outlasts the background sleeping, not the browser, and is cleared with an update or reload of Tab-Bat. When the background wakes in the same browser session, the steps come back. A step goes there only once its changes are in the database; a failed write is logged and tried again with the next save (undo itself works on from memory).
- Bounded: at most 2 MiB (`MAX_UNDO_SESSION_BYTES`, of Chrome's 10 MiB for the session's memory, which the private windows share), the newest steps first.
- Never there: a step that touches an entry of a list kept private, before or after it, including the confirmed move between private and normal. Such a step stays in memory only, and so do all steps older than it, so that after a restart undo takes back the same steps in the same order, only fewer. Node ids of private windows can be among the children of the root in a stored step: a random id, no title, address or note, in the same memory that holds the private windows themselves. When a list is made private, its steps leave the session's memory with the next save.
- What comes back is checked at the boundary (shape, ids, kinds of node). A step that does not fit, or that names a list that is not here, not loaded or private now, is left out with every older one.
- When a list leaves the device (unloaded, left, deleted), all undo and redo steps are forgotten, in memory and in the session's memory at once, so undo cannot bring its entries back into another list.

## Rejected alternatives

- Deleting open tabs of a mixed window on close: conflicts with keeping when in doubt.
- An archive limit per device: two devices would work against each other. Deleting for a smaller size from another device without a backup here: that device's backup does not hold this device's state.
- Asking at import what to do with archived windows beyond the size: one more question for a case that keeping answers without loss.
- Keeping undo steps in the database: survives a browser restart, where browser ids mean nothing any more, and costs writes on every change; backups cover the longer term.
- Filtering undo steps per list when a list leaves: more complex than clearing them. Forgetting the steps whenever an entry changes its list outside a step: it would cost the undo history at every browser move between lists.
- Dropping redo when anything else touched a node of the step: field by field keeps both the step and the change from elsewhere.
- Sealing private steps for the session's memory: a key would have to be kept next to them in the same memory, which protects nothing.
