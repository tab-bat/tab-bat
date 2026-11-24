# 0040. Tidying up waits for the devices that read the list

Status: accepted; replaces the pruning rule of [0018](0018-snapshots-pruning.md)

## Context

[0018](0018-snapshots-pruning.md) pruned a list's events only when every device with a note in the storage location had a snapshot of it. Devices that do not read the list never write one: the list is not loaded there, or it is a private list whose key that device does not have. One such device in the same storage location kept a list's events from ever being tidied up, and every round read more of them.

## Decision

- Each device's note says which lists it reads (`reads`: active or read only, with their key).
- Events of a list are pruned when every device that reads it has a snapshot there, this device included; the newest event of each device always stays. A note without `reads` (an older version) counts as reading every list.
- A device that loads the list later, or gets its key, fills the gap from the snapshots of the others: what was pruned is covered by every reader's snapshot ([0039](0039-no-pack-passed-over.md)).

## Rejected alternatives

- Waiting for every device with a note (the rule before): events grow for good as soon as one device does not read the list.

## Consequences

- A note may be older than the lists a device reads now. Counting too few readers is safe (the later reader fills from snapshots); counting too many only delays tidying up.
