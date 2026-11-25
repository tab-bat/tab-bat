# 0066. A pack number taken by another pack: sent again under new numbers

Status: accepted; refines [0017](0017-packs-cursors-errors.md) ("appending never overwrites an existing pack")

## Context

A pack is never written over (0017). But when a number of this device was already there with other content (two installations under one device id, a record from before a stop that a place got ahead of), the server dropped the second pack in silence (`ON CONFLICT DO NOTHING`) and a folder or WebDAV skipped it as "already there". The device took it as sent, its events never reached the others, and the pack under that number, not written by this record, was taken as its own and never read.

## Decision

- The server refuses a number already there with other content: 409 `{error: 'taken', seq, last}`, and stores nothing of that request. The same content again is a pack sent twice, and harmless (200).
- A folder or WebDAV does the same on the client side: a pack file there with other content (whole JSON, not cut off) is `PackTaken`; the same content is skipped; a file cut off is written again, as before.
- The device treats "taken" like a place that lost its packs: it moves past the last number there, reads that place again from the start (its own numbers up to there like another device's, `ownBefore`), and sends its whole state again under new numbers. Packs cannot be renumbered as they are: the number is sealed into them (0019).
- `ownBefore` is cleared only once every place read has read this device's numbers up to it: one place may hold another pack under a number than the others.

## Rejected alternatives

- Writing over the pack there: loses the other one's events for every device that has not read it.
- Renumbering the packs waiting here: they would no longer open, their number is bound into the seal.

## Consequences

- Two installations under one id keep taking each other's numbers until one of them takes a new id (the check for a copied profile); each time the whole state goes out again, nothing is lost.
- A place read again from the start costs one full read of it.
