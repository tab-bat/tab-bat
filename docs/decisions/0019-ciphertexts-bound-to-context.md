# 0019. Ciphertexts are bound to their context

Status: accepted; extended to join answers and backup envelopes by [0057](0057-join-answers-and-envelopes-bound-to-context.md); format 1 is now refused where a context is expected (see below), in backups too since [0072](0072-nothing-before-0-48-12-is-read.md)

## Context

With only the storage key, a file could be copied to another place (a pack into another list, a description onto another list) and still open.

## Decision

- Every sealed text carries its context as additional authenticated data (`tab-bat|<kind>|<list>|<device>|<number>`): packs, snapshots, list descriptions, secrets, device notes, settings and sealed backup parts. Format version 2.
- With a key set, a file without encryption is rejected.
- With a key set and a context expected, an encrypted text of format 1 (bound to nothing, written before 0.41) is refused as well: kept as it was (0.41 to 0.48.12), it let a place pass an old file off as any other sealed with the same key. It still tells whether the key fits: another key is `wrong-key` as before, the right key `old-format`. Its content is never used.
- A refused file is handled like one that cannot be read, never as "not there" with a conclusion: a pack waits (a snapshot covers it), a snapshot does not count, a device note is passed over. Files the device itself writes are written anew in format 2: a list description or a private list's sealed description sealed with the key here (taken as not there, not as locked), the settings file (taken as empty).
- Sealed parts of a backup in format 1 are refused too ([0072](0072-nothing-before-0-48-12-is-read.md)): the right key gives `old-format`, and the restore or import refuses the whole backup with a message that it was made by a Tab-Bat older than 0.48.12. (Until then they still opened there, as a backup is a file the user keeps, not a place.)

## Consequences

- Every format sniffer (for example the check whether something looks sealed) must know all versions.
- A user with files from before 0.41 still in a place: an old pack whose device never wrote a snapshot since waits as "cannot be read yet" until another device's snapshot covers it; descriptions and settings are written anew by the next round of a device that has them.
