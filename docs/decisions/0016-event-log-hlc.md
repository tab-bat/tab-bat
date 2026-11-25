# 0016. Each device writes its own event log; merged with hybrid logical clocks

Status: accepted; the merge order of a round is refined by [0048](0048-changes-here-before-changes-from-elsewhere.md); what a pack with events left out counts as by [0055](0055-a-pack-with-events-left-out-is-not-read.md)

## Context

Several devices change the same list, often offline, through storage locations that only store files. Overwriting a shared file loses changes.

## Decision

- A change is an event; each device appends packs of events only to its own log (`lists/<list>/events/<device>/<n>`) and reads the others'. Nothing of another device is overwritten.
- Times are hybrid logical clocks (wall time, counter, device), comparable as text. Each field of a node is last-writer-wins; a node's place (parent and the sibling it follows) is too. Deleting leaves a tombstone; a later change brings the node back. Cycles and missing parents land on the top level, the same on every device.
- Only shared fields travel (`SHARED_FIELDS`): names, titles, addresses, notes, favourites, colours, archive marks. Open state, window positions, collapsed state, the active tab, sound, split view are device-only.
- Applying events never deletes or archives something open here; a remote delete closes it here and is not sent back. Before a node deleted elsewhere is removed, children that are new, moved in, changed here or still present elsewhere are lifted out (to their place, or into "Recovered").
- Nodes of unknown types from newer versions are kept and passed on, not shown and never sent as deleted. Events with an invalid shape are dropped and logged.

## Rejected alternatives

- One shared file per list: lost updates.
- Move algorithms and fractional indexing from the literature, and conflict copies for notes: more than the merge needs; field-level last-writer-wins is enough.

## Consequences

- A new node field must be classified: shared (and backed up), backed up only, or device-only.
- The merge is pure and tested with randomized runs of several simulated devices; the tests assert that all end with the same tree and that nothing is lost.
