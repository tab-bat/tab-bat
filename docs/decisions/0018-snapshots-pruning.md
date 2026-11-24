# 0018. Snapshots and pruning

Status: accepted; the pruning rule is replaced by [0040](0040-tidying-up-waits-for-readers.md)

## Context

Event logs grow forever, and a new device would have to read all of them.

## Decision

- Each device writes a snapshot of each list after 50 packs or once a day (`lists/<list>/snapshots/<device>`), with the original event times. A new device starts from the newest snapshot and reads only newer events. A device that writes a pack that jumps over numbers writes a snapshot in the same round.
- Events are pruned only when every device with a note in the storage location has a snapshot; the newest event of each device always stays.
- A device that comes back after pruning fills its gap from a snapshot that reaches further.

## Rejected alternatives

- Snapshots that restamp events: could bring deleted entries back.

## Consequences

- Removing a device also removes its snapshots.
