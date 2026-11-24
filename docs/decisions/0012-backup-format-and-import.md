# 0012. Backup format and import: only add, check first, all or nothing

Status: accepted; the rule on which fields are copied is superseded by [0040](0040-backup-fields.md)

## Context

Backups, exports, imports from Tabs Outliner and bookmark files, and trees from other devices all come from outside the running tree and can be old, newer, damaged or hostile.

## Decision

- Import and restore add saved windows; nothing is overwritten. Windows that exist already (same addresses and notes) in the list they go into are not added twice; they only get what they lack (notes, stars, position). A twin in another list never counts, so nothing of a private list fills in a normal one. Private windows never count as existing.
- "Replace" is a separate, red, confirmed path that clears only after the file was read, opened and checked, and takes a backup first.
- Every file is normalized before use (`normalizeNodes`): one root, unique ids, no cycles, tabs only in windows, allowed fields with checked types, a node limit; orphans go to "Recovered". Import runs without recursion and rolls back on error.
- The format has a version (`BACKUP_VERSION`, now 2). Older versions are read; a newer one is reported, not guessed. Import copies all fields except this browser's own (device-only fields), so a new field is never dropped silently; unknown node kinds become tabs (with an address) or notes.
- Sealed private lists go only into their own private list, never into another one.

## Rejected alternatives

- An explicit list of fields to copy: missed a field once, which turned archived windows into saved ones.

## Consequences

- New node types or file sections raise the version; new fields do not, since all fields are copied.
- A round-trip test over all fields guards the format.
