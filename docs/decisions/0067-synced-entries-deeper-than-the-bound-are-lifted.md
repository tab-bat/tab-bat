# 0067. Entries from another device deeper than the bound are lifted

Status: accepted; extends the depth bound of [0054](0054-what-a-check-at-the-boundary-covers.md) to sync

## Context

Files from outside (backups, imports, pasted text) are cut to `MAX_DEPTH` levels: deeper entries are lifted, never dropped. The sync took a shared tree in at any depth. The background walks it with stacks of its own, but the view draws and filters the tree by recursion (`filterTree`, `visibleOrder`, a `TreeItem` per level): a chain 20,000 deep from another device, or from anyone with the storage key, would overflow the view on every device that shows the list.

## Decision

- When a list's shared state is taken into the tree (`applyShared`), entries deeper than `MAX_DEPTH` below the root go into the list's window "found again", with what hangs below them, as a backup does with them; deeper ones again further down, so that nothing stays deeper than the bound. Nothing is dropped.
- They are moved in the tree as it is (not rebuilt), so that what is open stays linked to the browser; what is open, or holds something open, stays where it is.
- The lift is a change here like any other: it goes out as moves, and the other devices take the same shape.

## Rejected alternatives

- Refusing the events that make a chain too deep: the entries would be lost, and every device would have to agree on which ones.
- Making the view walk without recursion only: the tree window would still have to show thousands of nested levels.

## Consequences

- Two devices that lift the same chain at the same time each make a window "found again"; both stay, one may end empty.
- An entry nested deeper than the bound on this device is lifted too, the next time the list takes something in.
