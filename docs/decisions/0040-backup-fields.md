# 0040. Backup fields: one checked list per kind of node, held to the types

Status: accepted; replaces the field rule of [0012](0012-backup-format-and-import.md)

## Context

[0012](0012-backup-format-and-import.md) says that import copies all fields except the device-only ones, so that a new field is never dropped. Since every file is made sound first (`normalizeNodes`), that is no longer true: making sound keeps, per kind of node, only the fields in `FIELDS` (`src/lib/tree/field-checks.ts`), each with a type check, and drops the rest. The allowlist is what keeps a damaged or hostile file from bringing fields of the wrong type, or fields Tab-Bat does not know, into the tree. It is also the explicit field list 0012 rejected, because such a list once missed a field and turned archived windows into saved ones.

## Decision

- Every node field is in exactly one group: structural (`id`, `type`, `parentId`, `children`), common to all kinds (`COMMON`: `collapsed`, `listId`), device-only (`DEVICE_FIELDS` in `src/lib/tree/types.ts`), naming another node by id (`ID_FIELDS`), or backed up (`FIELDS`, with a check per field).
- The compiler holds `FIELDS` and `COMMON` to the node types (`satisfies`): a field added to a node type that is in none of the groups is a type error until it gets a check or is declared device-only; a check for a field the type does not have is an error as well.
- Import still copies `{ ...source }` of the sound node minus device-only, id and placing fields, so the copy itself has no list to forget.
- `DEVICE_FIELDS` is the one list of this browser's fields: import leaves them out, and a test makes sure none of them is backed up or shared (`SHARED_FIELDS`).
- The round-trip test over all fields asserts that its tree holds every field in `FIELDS`, so a new field cannot pass it untested.
- Everything else of 0012 stands.

## Rejected alternatives

- Copying all fields of the file, as 0012 said: a file from outside could then put any field of any type into the tree.
- A list checked only by tests: it depends on the test tree being extended, which is the step that gets forgotten.

## Consequences

- A new node field fails the type check until it is decided: backed up (a check in `FIELDS`, and in the round-trip tree), device-only (`DEVICE_FIELDS`), and shared or not (`SHARED_FIELDS`).
- New fields still do not raise the backup version; an older Tab-Bat drops a field it does not know when it reads a newer file of the same version.
