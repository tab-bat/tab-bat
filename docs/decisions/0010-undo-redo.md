# 0010. Undo and redo

Status: accepted; "only in the background's memory" superseded by [0064](0064-undo-steps-outlast-the-background-sleeping.md)

## Context

Almost every action in Tab-Bat can destroy something. Undo is the main safety net besides backups.

## Decision

- Every tree change records the previous version of the nodes it touches; undo restores them, repairs links and then reconciles with the browser. What a step closed is reopened at its place.
- One user action is one step, also for batches, imports and "delete all"; side effects (a window that empties, a last tab closing) do not create their own steps.
- Undo never removes open nodes. An undo is itself a step that goes onto the redo stack; any new step clears redo.
- Only in the background's memory, the last 30 steps; gone after a browser restart.
- Changes that come in through sync have no undo step; undoing an own action is itself a change that syncs.
- When a list leaves the device (unloaded, left, deleted), all undo and redo steps are forgotten, so undo cannot bring its entries back into another list.

## Rejected alternatives

- Persisting undo: costs writes on every change; backups cover the longer term.
- Filtering undo steps per list: more complex than clearing them.

## Consequences

- Actions that undo cannot cover need a confirmation and a backup first.
