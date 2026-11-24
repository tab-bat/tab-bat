# 0053. A list deletion that has begun completes, also after a stop

Status: accepted; extends [0023](0023-deleting-lists-safely.md)

## Context

Deleting a list changed the tree in memory, wrote the lists setting, and saved the removal of the entries only afterwards. A stop in between left entries without their list, which the next start moved into another list (for a private list, into a normal one); a failed lists write followed by a stop left the list empty in the settings, and the next round sent all its entries as deleted.

## Decision

- Open windows move out first, as before. The list's remaining entries are then parked with a deletion mark, in the same write as the tree change. If that write fails, everything goes back as it was and the error is shown.
- Only then are the lists, the status and the default list written, and the parked entries dropped last. Until that is done, the list counts as being deleted: later edits and values reported from storage leave it out.
- At start, a list parked with the deletion mark is finished before the tree or any round sees the lists. If finishing fails, the list stays gone in memory and the next start tries again. A marked list that would leave no list at all is kept, with its entries, and unmarked.

## Rejected alternatives

- Undoing a half deletion at start: the user asked for the deletion, and other devices may already have its mark.
- Relying on the privacy guard (0052) to keep entries in their list: it would keep a private list's entries, but not stop an empty list from sending deletions.

## Consequences

- A deletion whose lists write failed still completes; the settings page may show the list until the next start, and the error is shown.
