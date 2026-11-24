# 0048. Changes made here go into the state before what came from elsewhere

Status: accepted; refines how a round merges in [0016](0016-event-log-hlc.md)

## Context

A change made here and not yet sent lost against an older change of the same field from another device, because the shared state was applied first and the local change then counted as already overruled. An entry deleted elsewhere also took along what was open, added or changed under it here.

## Decision

- A round first puts the changes made here into the state, as events stamped when the round takes them, then applies the shared state. The newest time wins field by field. A record that knows nothing yet keeps the old order.
- What is open here and not deleted elsewhere is not closed with a deleted entry: it moves up next to the deleted entry in its window, or, if the deleted entry is the open window itself, it is closed and kept, saved, in "Found again".

## Rejected alternatives

- Shared state first: an unsent local change silently loses to an older one from elsewhere.
- An edit time per field in the tree: a new device-only field on every entry, for a gain only when the same field is edited on two devices between two rounds.
- Closing everything inside a window deleted elsewhere: loses what is new or changed here.

## Consequences

- When the same field is changed on two devices between two rounds, the change taken into a round last wins; a device that was offline can win over a newer change already sent.
