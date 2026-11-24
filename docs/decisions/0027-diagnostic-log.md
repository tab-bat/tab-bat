# 0027. The diagnostic log: identifiers only

Status: accepted

## Context

Bug reports need to know what happened in which order, without exposing what the user browses.

## Decision

- A ring buffer of recent events (browser events, view actions, sync rounds, matching at startup) that the user can save and attach to a bug report.
- It contains identifiers, positions, counts and flags only: no titles, addresses, notes or names. Fields are allowed one by one (an allowlist), also for new message types; arrays appear as counts; address hashes are not used.
- Nothing from private windows: their entries are skipped, and identifiers of private nodes, windows and tabs are replaced by "(private)" (`scrubPrivate`). The tree part of the saved file leaves out the nodes of private lists too, since a bug report goes to people without their key.
- That two tabs show the same page is said by a number per file (`page`, counted in the order of the tree), never by anything derived from the address.

## Rejected alternatives

- A denylist of fields: new fields leaked by default.
- An optional "with addresses" mode: not needed.

## Consequences

- Every new log entry goes through the same filter; a test checks that no titles or addresses leak.
