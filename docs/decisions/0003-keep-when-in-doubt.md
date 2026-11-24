# 0003. Keep when in doubt: no data loss

Status: accepted

## Context

People keep thousands of tabs in Tab-Bat for years. Losing a window or a list is the worst thing that can happen; keeping one entry too many costs a click.

## Decision

- Every change is saved immediately.
- When the code cannot tell whether something should go, it stays: an open tab that cannot be matched after a restart becomes a saved tab; a closed window whose tabs are partly saved keeps them; entries whose parent is gone go to a saved window "Recovered"; a private list whose key does not fit is locked, not deleted; a list deleted on another device that is still in use here is kept and the user asked (see 0023).
- Anything that deletes in bulk (delete all, replace on import, delete or leave a list, shrink an archive, clean up) takes a backup first, and is one undo step where possible.
- The tree repairs itself and never throws: orphans are reattached, cycles broken (`repair`, `heal`).
- Write failures are not lost: what could not be saved goes out with the next write (`UnsavedChanges`).
- Nothing in a storage location is deleted right away by one device for another: tombstones, and folders set aside under `_removed/` for 30 days.

## Rejected alternatives

- Asking the user in every unclear case: too many questions, and most cases happen in the background (browser shutdown, sync).

## Consequences

- Every new path that removes data has to say what happens when it is interrupted, restarted, synced or undone.
- Property tests assert that nothing is lost, not only that devices agree.
