# 0008. Lists

The list as the unit of what is kept and synced, and how a list is deleted without taking it from someone.

## Context

- Sync first meant one-way snapshots per computer ("other computers"), then shared "rooms" that only worked with the server. Both were awkward: one person wants the same lists on all their devices, and different lists for different contexts.
- Deleting a list leaves a deletion mark in every storage location, and every device that reads it deletes the list too. A device cannot always see which other devices use a list: devices report only in the storage locations they use themselves.

## Decisions

### The list

- Tab-Bat manages the devices of one person. There is no sharing between people beyond exports, codes and invitations to private lists.
- The unit is the list: a named set of windows ("My list", "Work"), stored in every connected storage location. Each device chooses per list: active (in the tree), read only (shown at the bottom, updated) or not loaded (stored, out of the way). Lists can also be hidden on a device.
- Several lists can be active at once, each under its head in the tree. Every window belongs to one list. New windows go to the list of the window they come from, or to the list with the dot (default list).
- Dragging between active lists moves; from a read-only list it copies.
- 2026-12-03 (#173): moving or copying windows into another list from a menu ("Move all windows to ›" and "Copy all windows to ›" at a list's head, the lists in a window's "Move ›" and "Copy into list ›") is a drop on that list's head: the same message (`move-to-list`), the same questions, one step and one save for any number of windows. "All windows" are the list's entries on the top level outside the archive (`wholeList` in `src/lib/tree/lists.ts`); the archive stays with its list, for moving as for copying. Only active lists are offered, never the list the windows are in; a read-only list and the private windows offer neither ("Keep all" is theirs). Deleting a list points to "Move all windows to ›" in its question and offers no move of its own. Rejected: taking the archive along when moving (the other list's smaller archive would delete the oldest at the next window that closes, without a backup), and a choice "move its windows to …" in the delete dialog (a second way for entries to change their list, from a page without the tree and its questions).
- 2026-12-08 (#244): what is inside windows (tabs with what is below them, tab groups, notes there), put on a list's head by a drop or by Ctrl+X and placing, goes into one new saved window at the end of that list, also of the list it is in, in the same `move-to-list` step as the windows put there with it (`looseIntoList` in `src/lib/tree/private-list.ts`): the same questions, one undo. Open tabs open that window with them or close and stay saved there, as `moveIntoSaved` says for tabs moved into a saved window; between private and normal windows they close first and open again there. A copy (Ctrl, ⌥ on a Mac) makes saved copies in a new window. The arrow keys stop on the lists' heads as on rows (`treeStops` in `src/entrypoints/tree/keyboard.ts`), and a text pasted with a head focused goes to the end of that list (`paste` with `listId`). Rejected: tabs on a head into the list's last window (which window that is changes with every move, and a closed one would take them out of sight), and nothing at all (a drop that is taken and does nothing).
- Lists, their names and archive sizes travel; whether a list is active, collapsed or hidden is per device.
- Everything works with every kind of storage location, and without one; the server is only faster.
- The first list gets its own id and the device's name before it goes out the first time, so devices do not mix their first lists.
- 2026-11-28 (#27): an import that makes lists here can take the place of the first list a fresh install made for itself (moving to the store version with an export whose first list was deleted). Never deleted: the imported list takes its role, and the first list leaves the lists only when it is still as the install made it. All of these hold, checked on the state right after the import (its entries in, its windows linked), or it stays: it has the first list's id; it is active and loaded here; it is not private; its name is empty or the default name in one of the languages; this device has no storage location (set up, on or off, the server, or a list record from one), so no other device can know it; it holds nothing but open windows nobody touched (no name, star, lock, "next on close", fold, note, kept or starred tab, saved tab, group, section, note, saved or archived window); and the import made a list that is active here, normal (not private) and holds entries. The untouched open windows and the default for new windows go to that list. The browser's open windows count as nobody's entries here because a new install puts every window it finds into its first list; requiring no window at all would keep the list in every real move. The decision is a pure function (`firstListStep` in `src/lib/lists/empty-first-list.ts`). Undoing the import brings no list back; the windows the undo restores land in a list that is there. Rejected: deleting the list through the normal deletion (it leaves a deletion mark for other devices, needless for a list no other device knows), and a note in the README to delete it by hand.

### Deleting a list

- Removing a list is a decision for all devices. Deleting stays possible everywhere; it only asks where it may take something from someone.
- Each list shows when it was changed last and on which device, read from the times of its events (they travel through every storage location, unlike device notes). The device list says "no device seen from here has it active", not "no device".
- Deleting a list that another device changed in the last 30 days, or that a visible device has active, warns and offers "hide on this device" first.
- A device where the list is in use (active and changed here in the last 30 days, or with open windows) does not delete it on a mark from elsewhere: it keeps it and asks "keep (for all devices)" or "delete here too". Keeping makes the list newer than the mark; it goes out again, and devices that deleted it get it back as a read-only list with all entries (events stay in the storage locations when a list is deleted).
- The deletion mark names the device that deleted it (sealed for private lists). Devices that delete show a notice with that device and the way to the backup.

### A begun deletion completes

- Open windows move out first. The list's remaining entries are then parked with a deletion mark, in the same write as the tree change. If that write fails, everything goes back as it was and the error is shown.
- Only then are the lists, the status and the default list written, and the parked entries dropped last. Until that is done, the list counts as being deleted: later edits and values reported from storage leave it out.
- At start, a list parked with the deletion mark is finished before the tree or any round sees the lists. If finishing fails, the list stays gone in memory and the next start tries again. A marked list that would leave no list at all is kept, with its entries, and unmarked.
- A deletion whose lists write failed still completes; the settings may show the list until the next start, and the error is shown.

## Rejected alternatives

- A session switch that swaps all windows: too disruptive.
- Separate sync paths for the server and for files: one model for all (see [0009](0009-sync-engine.md)).
- Trusting "active on no device": the device may simply not be visible from here.
- Undoing a half deletion at start: the user asked for the deletion, and other devices may already have its mark.
- Relying on the privacy guard ([0002](0002-private-data.md)) to keep entries in their list: it would keep a private list's entries, but not stop an empty list from sending deletions.
