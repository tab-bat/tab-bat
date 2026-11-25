# 0022. Joining with commitment and a comparison code

Status: accepted; its confirmation part is replaced by [0045](0045-both-sides-confirm-the-comparison-code.md); the answer is bound to the join by [0057](0057-join-answers-and-envelopes-bound-to-context.md); joining with a Tab-Bat older than 0.48.12 is refused since [0072](0072-nothing-before-0-48-12-is-read.md)

## Context

A new device needs the storage key or a list key, through a storage location that someone else might be able to write to.

## Decision

- Joining uses ECDH (P-256) through files in the storage location: request, offer, reveal, answer. The request contains only a hash of the new device's public key, which is revealed after the offer (commitment).
- Both devices show a short comparison code derived from both public keys and the context (which storage location or list, which request); the user compares them. Each side computes only with values it remembered itself.
- A received list key is kept only if it opens the list's description. Requests expire after 30 minutes; join files are validated.

## Rejected alternatives

- Longer comparison codes without commitment: weaker and harder to compare.

## Consequences

- No server is needed; any storage location both devices can write to works.
