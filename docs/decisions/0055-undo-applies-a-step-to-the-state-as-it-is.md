# 0055. Undo applies a step to the entries as they are now

Status: accepted; refines [0010](0010-undo-redo.md), extends [0052](0052-one-writer-for-an-entrys-list.md)

## Context

A step kept the earlier versions of the nodes it touched, and undo put them back whole. What changed since without a step of its own went back with them: a window taken into another list ("take the open windows", the confirmed move) returned to its old list with the tabs opened in it meanwhile; a note that came from another device was cleared and sent out as cleared; a tab that had gone to another page came back with its old address, and the reconcile after the undo split it into a saved entry and a new open one.

## Decision

- A step remembers each node's version and list right after it, besides the earlier ones.
- Of a node still there, undo and redo put back only the fields the step changed; every other field stays as it is now. A node the step made or removed, or one gone since, gets its whole earlier version (or goes), as before.
- Undo changes an entry's list only to take back the step's own move. Every other entry stays in, or goes back into, the list it is in now: where it was before the undo, or a "found again" window of that list. A node that comes back from nothing into a window that is in another list now goes into its own list.
- Of a tab that is still open, undo keeps what the browser decides: address, title, icon, pinned, in front.

## Rejected alternatives

- Forgetting the undo steps whenever an entry changes its list outside a step: it would cost the user the undo history at every browser move between lists.
- Dropping redo when anything else touched a node of the step: field by field keeps both the step and the change from elsewhere.

## Consequences

- A step holds twice the nodes in memory (before and after), for the last 30 steps.
- Undo after a change from elsewhere to the same field takes back the step's value over the one from elsewhere; that is what undo is for.
