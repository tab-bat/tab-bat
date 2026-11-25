# 0064. Undo steps outlast the background sleeping

Status: accepted; supersedes "only in the background's memory" in [0010](0010-undo-redo.md)

## Context

Undo steps lived only in the background's memory (0010). Chrome stops a quiet service worker after 30 seconds (a tree view keeps it awake while open; without one, nothing does), and then undo was empty without a word. Deleting a single entry has no other net: no question and no backup of its own.

## Decision

- After every save, the last undo and redo steps also go into the session's memory (`storage.session`). It outlasts the background sleeping, not the browser, and is cleared with an update or reload of Tab-Bat. When the background wakes in the same browser session, the steps come back. A step goes there only once its changes are in the database; a failed write is logged and tried again with the next save (undo itself works on from memory).
- Never there: a step that touches an entry of a list kept private (the private windows and every private list), before or after it, including the confirmed move between private and normal. Such a step stays in memory only, and so do all steps older than it, so that after a restart undo takes back the same steps in the same order, only fewer. Node ids of private windows can be among the children of the root in a stored step: a random id, no title, address or note, in the same memory that holds the private windows themselves, and gone with the browser.
- When a list is made private, its steps leave the session's memory with the next save (one runs right after the lists change).
- Bounded: at most 2 MiB (of Chrome's 10 MiB for the session's memory, which the private windows share), the newest steps first; at most 30 steps per stack, as in memory.
- What comes back is checked at the boundary (shape, ids, kinds of node). A step that does not fit, or that names a list that is not here, not loaded or private now, is left out with every older one: undo never brings entries back into a list that left or into another one.
- Forgetting the steps (a list leaves the device, 0010) forgets them in the session's memory too, at once.
- Undo of a step that came back applies it to the entries as they are now (0058), like any other.

## Rejected alternatives

- Keeping the steps in the database: survives a browser restart, where browser ids mean nothing any more, and costs writes on every change; backups cover the longer term (0010).
- Sealing private steps for the session's memory: a key would have to be kept next to them in the same memory, which protects nothing.
- Only saying in the delete notice that undo is available for a short while: the steps can be kept at little cost.

## Consequences

- With private windows or private lists in use, fewer steps survive a restart of the background.
- A write to the session's memory with every step that changes something, of the steps kept (usually small).
