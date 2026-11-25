# 0057. Join answers and backup envelopes are bound to their context too

Status: accepted; extends [0019](0019-ciphertexts-bound-to-context.md) and [0022](0022-joining-with-comparison-code.md); version 1 envelopes and joins without `seal: 2` / `v: 2` are refused since [0072](0072-nothing-before-0-48-12-is-read.md)

## Context

0019 bound every sealed text to its context, but two ciphertexts were left out. A join's answer was encrypted with the raw ECDH output as its key, without key derivation and without additional data; nothing could be swapped as long as every key pair serves one join, but the answer was not bound to the join whose code was compared. A daily backup in a storage location (an envelope) carried who wrote it, when and what kind outside its ciphertext, unprotected, and its ciphertext had the same build as a sealed text of format 1, so a place could pass one off as the other.

## Decision

- A join's answer key comes from HKDF-SHA-256 over the ECDH output, with the join's context (the text its comparison code is made from) in `info`; the same context is the answer's additional data. Such an answer says `v: 2`.
- A request of this version says `seal: 2`. Until [0072](0072-nothing-before-0-48-12-is-read.md), a device with the key answered a request without it as older versions did, and the new device opened an answer without `v` as before; since then both are refused with a message that the other device runs a Tab-Bat older than 0.48.12.
- An encrypted envelope binds its outside fields (kind, the writing device with its name, browser and version, the time) as additional data; envelope version 2. Version 1 envelopes are refused as made by a Tab-Bat older than 0.48.12 ([0072](0072-nothing-before-0-48-12-is-read.md)).
- Not bound, on purpose: the key check (older devices read it to tell whether their key fits; binding it would make them see a wrong key) and the access block of a settings file (its key is made from a password with a fresh salt for that file alone, so there is nothing to swap it with).

## Consequences

- An older version cannot read a version 2 envelope; nothing reads envelopes from a storage location today, and a restore that starts doing so reads version 2 only.
- Keys for an offer that an older version made and stored before an update could not derive bits; such an offer has long run out (a join lasts 30 minutes), and since 0072 an answer is always made with HKDF.
