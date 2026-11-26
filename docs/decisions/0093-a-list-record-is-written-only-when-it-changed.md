# 0093. A list's record is written only when it changed

Status: accepted

## Context

A list's sync record holds the list's whole state: every entry with a time stamp per field (`state`), what was last agreed with the tree (`known`), and small parts (cursors, numbers, packs waiting to go out). A round stored it before sending, after sending and at the end of the list's turn, and copied it once up front in case the tree could not be saved. Each store is one `put` of the whole record into IndexedDB, whether the round changed anything or not. With 11,700 entries that was about 16 MB per `put`, 49 MB and about half a second of the background's time in every round with nothing to do, every two minutes and after every message from the server.

## Decision

- The record store (`keptRecords`) leaves an edit unwritten when the record is the object last stored and has not changed since. Whether it changed is told without looking at its entries: `state` and `known` by their `Map` and by a count of changes made to them in place (`changedInPlace`, called wherever the code changes them in place: taking events in, a change here, a known entry dropped or newly projected); the packs by their objects (sealed packs never change); the small rest by its JSON text. Taken before the write, and cleared while a write is under way, so a change made meanwhile and a write that failed are written by the next edit.
- The order of the writes stays as it is (rule 2: the pack sealed into the record and the record stored before the pack goes out, `sent` stored after). Only writes that would store the same record again are left out.
- No copy of the record up front: when the tree cannot be saved, the record is let go in memory and read back from the database. Nothing of the round was stored before its exchange (only the emptying of a place, which is from before reading), so the stored one is the record before the exchange; it is marked to be taken into the tree again.
- Every unit test checks each edit left unwritten against the stored record (`src/test/setup.ts`): a change in place that does not say so fails the test that makes it.

## Rejected alternatives

- Comparing the whole record (deep equality) or hashing it: as costly as writing it.
- Splitting the record into a large part (the state) and a small one (cursors, numbers), so that noting a number writes a few hundred bytes: would also make the rounds with changes cheaper, but changes the stored format; left for the next change of that format.
- Writing once at the end of a list's turn: the store before sending is the guarantee that a stop between sealing and sending loses nothing; it stays.

## Consequences

- A round with nothing to do writes nothing; a round that sends one change writes the record twice (before and after sending), the round after it once more (the cursor over its own pack).
- Code that changes `state` or `known` in place must call `changedInPlace`; the check in the unit tests catches a missed one when a test reaches it.
