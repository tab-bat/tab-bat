# 0050. The archive never deletes what the user kept; a smaller archive needs a backup here

Status: accepted; extends [0007](0007-closing-saving-archive.md)

## Context

Pruning the archive deleted archived windows that had a name, a star or a note, and windows set to open one by one were archived like any other. A smaller archive size deleted even when the backup before it failed, and a smaller size from another device deleted with no backup and no undo step. Imported archived windows beyond this device's archive size went at the next close.

## Decision

- Kept windows are never pruned and do not count toward the archive size: a window with a name, a star or "open tabs one by one only", or one holding a note, a separator or a tab with a note or a star (`isKeptEntry` in `src/lib/tree/archive.ts`: a separator, like a note, was put there by the user; an archived window holds only what was open). Naming, starring or locking an archived window takes it out of the archive.
- A tab with a star stays saved when it or its window is closed, like a tab with a note. The clean-up "keep" mark does not count.
- Closing a window prunes only its own list's archive.
- A smaller archive deletes on a device only after that device's own pinned backup is stored, as one step to undo. Made here, it is refused if the backup fails; from another device, the previous size is put back as the newer change.
- An import brings archived windows beyond the list's archive size in as saved windows, and says so; a list created from a file keeps the file's archive size.

## Rejected alternatives

- Asking at import what to do with archived windows beyond the size: one more question for a case that keeping answers without loss.
- Deleting from a size from another device without a backup here: that device's backup does not hold this device's state.

## Consequences

- While one device cannot take backups, a smaller archive size can bounce back on the others.
