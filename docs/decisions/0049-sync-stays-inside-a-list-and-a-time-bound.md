# 0049. Sync stays inside a list and inside a time bound

Status: accepted; refines [0013](0013-data-from-outside.md), [0016](0016-event-log-hlc.md) and [0020](0020-private-lists.md)

## Context

Events come from other devices and from storage locations that someone else may be able to write to. A single event with an odd field name or a stamp far in the future could stop the round on every device or move every later stamp out of range, and an event naming an entry of another list moved that entry into its own list.

## Decision

- A stamp more than one day ahead of the local clock neither moves the clock nor enters the state. Such events are held, at most 1000 per list, until their time comes, and travel on in snapshots.
- Names from outside are looked up only among an object's own properties; names every object inherits are never fields or kinds.
- One list's failure in a round stops only that list; it is reported in the status and tried again in the next round.
- Sync never moves an entry between lists: an id the tree has in another list is left out, with what is below it, and nothing of it is sent.
- For the sync, a list's status is the tree's: a list wanted active but still parked counts as not loaded and is neither read nor written.

## Rejected alternatives

- Taking any stamp and trusting devices to have a correct clock: one wrong clock or one made-up event would hold back all devices for good.
- Dropping events stamped too far ahead: a device with a clock a little more than a day ahead would lose its changes.

## Consequences

- Changes from a device whose clock is more than a day ahead appear only once the other devices' time catches up.
