# 0097. A list shown read only is made sound like a backup

Status: accepted; extends [0067](0067-synced-entries-deeper-than-the-bound-are-lifted.md) to lists that are read only here

## Context

0067 lifts entries deeper than `MAX_DEPTH` when a list's shared state is taken into the tree. A list that is read only on this device is never taken into the tree: it is shown from its shared state as it is. A chain a few thousand deep from another participant reached the view unbounded, and the view walked it by recursion: it overflowed on every device that had the list read only, each time the tree window opened.

## Decision

- The nodes of a read-only list pass `normalizeNodes` where the read-only tree is built (`readOnlyNodes`), the check a backup, a sealed list and a copy from such a tree already pass: deeper entries go into a window "found again" with what hangs below them, loops and doubles are undone. Nothing is dropped.
- This is for showing only. Nothing is written back and nothing goes out: this device does not write to a list it only reads. The device that loads the list lifts for real (0067).
- The window "found again" of such a tree has the same id each time, so that it stays open in the view from round to round.
- A read-only tree is walked in one way, with a stack of its own and each node once (`tabsBelow`): the view, the search and the copy from it.

## Rejected alternatives

- The lift of 0067 itself (`liftTooDeep`): it moves entries in the live tree and sends the moves; a read-only list has neither a tree here nor the right to send.
- Only making the walk iterative: the copy and whatever reads these nodes next would meet the unbounded tree again.

## Consequences

- What a read-only list shows can differ in shape from what its writers see, until one of them lifts: the lifted entries show in "found again" here.
- A read-only list with more nodes than a backup may hold shows as not readable instead of freezing the view.
