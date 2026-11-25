# 0019. Ciphertexts are bound to their context

Status: accepted; extended to join answers and backup envelopes by [0055](0055-join-answers-and-envelopes-bound-to-context.md)

## Context

With only the storage key, a file could be copied to another place (a pack into another list, a description onto another list) and still open.

## Decision

- Every sealed text carries its context as additional authenticated data (`tab-bat|<kind>|<list>|<device>|<number>`): packs, snapshots, list descriptions, secrets, device notes, settings and sealed backup parts. Format version 2; version 1 is still read.
- With a key set, a file without encryption is rejected.

## Consequences

- Every format sniffer (for example the check whether something looks sealed) must know all versions.
