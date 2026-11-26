# 0051. Shared state changes by edits, never by writing back a copy

Status: accepted; [0094](0094-marks-of-work-to-do-and-the-smaller-shared-values.md) adds the smaller values beside them

## Context

A sync round reads the lists, awaits the storage locations, and wrote the lists it had read back as a whole: a rename, a deletion or a list made meanwhile was undone. The same shape was in other places: a list deleted while a list arrived during its backup, a list made private while it was renamed, a round that wrote back the joins it had read (a cancelled join came back, a new one went), and a round that stored its copy of a list's record after the list had left the device. Each fix so far was one place reading again after its awaits; the next new path could write a stale copy again.

## Decision

- State that several steps change (the lists, their status, a list's sync record, the join requests, the removed devices) has no setter. It changes only through an edit function that gets the value as it is when the edit runs: `editLists(change)` (list sync and lists controller), `editStatus(change)` (the lists' settings), `edit(listId, change)` of the record store (a list's record, in memory and in the database), `editValue(item, change)` (a stored setting).
- The lists controller applies an edit to the lists in memory at once, before any await, and the same change to what is stored. What follows a change (private windows closed, a smaller archive) is worked out from the lists right before and right after that edit.
- A list's record is forgotten in one step for every copy (`forget`). A round stores its record only while it is still the one held for the list; one forgotten meanwhile stays forgotten.
- Edits of one value run one after the other; a change that gives the value back unchanged writes nothing.

## Rejected alternatives

- Reading again before each write: it has to be remembered at every new path, and the compiler does not help.
- A lock around a whole round: the user's actions would wait for the network.

## Consequences

- Writing back an old array does not compile: the setter is gone.
- A change function is pure and quick: it may run on two copies (memory and storage) and does not await.
