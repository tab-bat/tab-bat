# 0045. Both sides confirm the comparison code

Status: accepted; replaces the confirmation part of [0022](0022-joining-with-comparison-code.md)

## Context

With 0022, only the device that hands out a key waited for the user to compare the codes. The new device took the key as soon as an answer arrived. Whoever can write to the storage location could then play the other side towards the new device, and the new device would keep a key the user never compared.

## Decision

- The new device opens an answer and keeps the key only after the user confirmed the same comparison code on it too. Until then it writes nothing but its request and its reveal.
- The device that hands out the key still sends it only after the user compared there.
- This applies to joining a storage location and joining a list alike. A join under way during an update waits for the new confirmation.

## Rejected alternatives

- Relying on the key check of the storage location to reject a wrong key: the same writer can replace the key check too.
- Comparing only on the device that hands out the key (0022): protects that device, not the new one.

## Consequences

- Joining takes one more click on the new device ("Same comparison code: confirm"); the texts say to confirm on both devices.
