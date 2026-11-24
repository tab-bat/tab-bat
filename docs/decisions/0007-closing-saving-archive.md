# 0007. Closing, saving and the archive

Status: accepted; extended by [0050](0050-the-archive-never-deletes-what-was-kept.md)

## Context

A window closed in the browser can mean "done with it", "keep it for later" or "the browser is shutting down". Chrome reports every window as removed when it quits.

## Decision

- Closed in the browser, a window is only marked (`closingSince`). If the browser still runs after a grace period of two seconds, the user closed it; otherwise the next start matches it again (see 0008).
- A window the user closed: a named, favourite or locked window stays saved with all its tabs; an unnamed one goes to the archive; open tabs of a window that also holds saved entries go to the archive as their own window, the saved entries stay.
- Tab-Bat's own "close" keeps the entry saved; "delete" removes it (and closes it if open). Children of a deleted tab move up; with Shift the whole subtree goes.
- The archive belongs to its list and keeps the last N closed windows; N is a property of the list that travels with it (all, a number, or none). It is not a setting of the device, so devices with different limits do not prune each other's archive.
- When a window closes, each tab records whether it was open, so a saved window can reopen just those.

## Rejected alternatives

- Deleting open tabs of a mixed window on close: conflicts with keeping when in doubt.
- An archive limit per device: two devices would work against each other.

## Consequences

- Shrinking an archive asks first, takes a pinned backup and is one undo step.
