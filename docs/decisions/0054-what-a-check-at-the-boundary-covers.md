# 0054. What a check at the boundary covers

Status: accepted; refines [0013](0013-data-from-outside.md) (its rules stay; this says what "checked" means)

## Context

0013 said that data from outside is checked at the boundary. Every review since found data that passed a check of its shape and still did harm: ids that were reserved or held path characters, names every object inherits, time stamps far ahead, values nested deeper than the code could write back, files and answers of any size. All of it was inside 0013's scope and outside its wording.

## Decision

- Outside is everything not made by this run of the code: files, storage locations, the server, other devices, messages, page addresses, the clipboard, drops, and what an older version stored.
- A check at the boundary covers, besides the shape: ids (`isListId`, `isDeviceId`, `isNodeId`: no reserved ids, no path characters, no inherited names), sizes and lengths, counts, depth (deeper entries are lifted, not dropped), and time stamps (bounded, and never steering this device's clock beyond 0049's bound).
- Every bound lives in `src/lib/limits.ts`; guards import it from there. A name from outside is looked up only in a `Map` or with `Object.hasOwn`.
- Every exported guard is run against the hostile values in `src/lib/test/hostile.ts` (`src/lib/hostile.test.ts`): it never throws an error of another kind, never hangs, and never accepts what is not fair for the field. A new guard without an entry there fails the test.
- `JSON.parse(...) as T` is refused by lint; outside text is read with `parseAs(text, guard)`.

## Rejected alternatives

- Checking only the shape and trusting the rest to the code behind the boundary: every review found a place where the code behind it trusted too much.
- Bounds next to each guard: they drifted apart (two copies of the passphrase rounds, two request timeouts).

## Consequences

- Texts over the length bound are cut on import and left out when they come in an event; a picked file or a download over its bound is refused before it is read.
