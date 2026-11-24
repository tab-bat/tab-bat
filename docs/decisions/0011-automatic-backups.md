# 0011. Automatic backups

Status: accepted

## Context

Undo lives in memory; a bug, a mistake noticed days later or a broken sync need an older state.

## Decision

- Backups of all lists (private lists sealed with their own key) in IndexedDB: at every browser start, at a chosen interval, and always before anything destructive (delete all, replace on import, delete or leave a list, shrink an archive, clean up).
- Rotation is thinning, not a count: the newest N, one per day for 14 days and one per week for 8 weeks; backups taken before deleting are kept for a month; the largest is kept while the newest is less than half its size.
- Optionally also into the download folder (optional `downloads` permission); a download counts only when the browser reports it complete, and only then are old ones removed.
- Each storage location also gets a backup per device per day.

## Rejected alternatives

- Keeping the last N: after a large deletion the last good state disappeared within a day.

## Consequences

- Backups in the browser's database are lost when the extension is removed; the settings say what protects against what (mistake, new browser, lost device).
