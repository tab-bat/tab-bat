# 0008. Recognizing windows after a restart and on waking

Status: accepted

## Context

After a browser restart, windows and tabs come back with new ids. After the service worker slept within one session, ids are the same but events may be pending.

## Decision

- A new browser session is detected by an empty `storage.session`.
- On a new session, previously open windows are first detached, then paired with the restored ones by their tab addresses: a pair counts if at least half of the tabs match, measured against the larger window; the best pairs go first. Windows open at shutdown come first, then saved and archived ones. Tab groups are matched by the tabs they contain.
- The same rule links windows that other programs open (reopen closed window, history), retried for some seconds because tabs arrive one by one. Only windows without an identity of their own (unnamed, only open tabs) are linked automatically; "link open windows" in the menu is a looser manual variant.
- Waking within the same session trusts tab ids: a tab keeps its node even if its address changed, and links that no event resolves are saved after twice the closing grace period (see 0007).
- The "session seen" marker is set only after the matching is saved.
- An interrupted opening of a saved window (recorded in `storage.session`) is resumed when exactly one window fits.

## Rejected alternatives

- Matching by browser ids across sessions: they are reused.

## Consequences

- Matching is a pure function with tests; changing the threshold changes behaviour for everyone with a large tree.
