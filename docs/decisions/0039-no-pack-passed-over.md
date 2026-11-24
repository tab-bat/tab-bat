# 0039. No pack is passed over: waiting without exceptions, a bounded fallback

Status: accepted; refined for removed devices by [0047](0047-removed-device-packs-taken-in-not-claimed.md); replaces the waiting rule of [0017](0017-packs-cursors-errors.md)

## Context

[0017](0017-packs-cursors-errors.md) moves the read cursor only over packs read without a gap, but three paths still passed packs over without a word, and a later snapshot then claimed them as covered:

- A reader new to a device took that device's first pack at any number; with folder sync programs a small later pack often arrives before the first one, which was then skipped for good.
- A record made anew (a list kept elsewhere after it was deleted here, a private list joined again) went on with this device's numbers and took all its own packs as already in its state, although its state was empty.
- On the Tab-Bat server, packs held back behind a gap were not read again once a snapshot filled the gap.

## Decision

- Every device's packs are read from number 1 on, also for a device this reader has never read. Whatever does not start there waits for the missing pack or for a snapshot that covers it. Every legitimate jump (a place emptied, a new key, tidying up) comes with such a snapshot.
- This device's own packs are taken as known only if this record wrote them. Numbers from before the record (`ownBefore`) are read like another device's; until they are read, its snapshots claim its own packs only as far as they were read.
- When a snapshot fills a gap, the packs held behind it are taken in the same round, and the server's position never runs past a pack that still waits.
- A device's packs that wait longer than two days (`WAIT_AT_MOST_MS`, twice the snapshot interval) are no longer held back: the packs after the hole are taken in each round (any order gives the same state), but the cursor stays at the hole, the status still says "cannot be read yet", and no snapshot claims it. A removed device is still not waited for at all.

## Rejected alternatives

- Accepting a gap after a while (moving the cursor past it): loses the missing pack for good once it arrives, and snapshots pass the hole on.
- Taking packs after a gap in at once: the tree would show half-applied changes of a device (moves before their parents exist) during the usual short waits of folder sync programs.

## Consequences

- A record that is made anew while its device already wrote to the list must set `ownBefore`.
- Anything that jumps over numbers must write a covering snapshot in the same round, or readers wait (and after two days take in what follows).
