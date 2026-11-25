# 0017. Packs, cursors and errors per storage location

Status: accepted; the waiting rule is replaced by [0039](0039-no-pack-passed-over.md); a number taken by another pack is handled by [0066](0066-a-taken-pack-number-is-sent-again-under-new-numbers.md)

## Context

Storage locations are unreliable: half-written files, login pages answered with status 200, out-of-order delivery by cloud sync programs, formats from newer versions, a service worker that dies mid-round.

## Decision

- Pack numbers are given out once. The record is saved before sending (the pack waits in it) and again after; appending never overwrites an existing pack, also not on the server.
- The read cursor moves only over packs that were read without a gap. A gap or a pack that cannot be opened is tried again every round until it opens or a snapshot covers it; the status says "cannot be read yet". A device the user removed is not waited for.
- A pack is dropped from the record only when every configured storage location has it; a location that missed packs gets the full state.
- Errors are handled per storage location: a failing location drops out of the round, the others go on, and the error is shown at that location. Requests time out after 30 seconds.
- Device notes and waiting packs are kept per storage location; a round replaces only what it actually read.

## Rejected alternatives

- Skipping what cannot be read: lost changes silently, and a later snapshot could claim them.

## Consequences

- Any new transport must refuse to overwrite a pack, have a timeout and report errors per location.
- State is saved around every network step, not only at the end of a round.
