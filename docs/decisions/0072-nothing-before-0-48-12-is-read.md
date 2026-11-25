# 0072. Nothing written before 0.48.12 is read, no join with an older Tab-Bat

Status: accepted; narrows [0019](0019-ciphertexts-bound-to-context.md), [0022](0022-joining-with-comparison-code.md) and [0057](0057-join-answers-and-envelopes-bound-to-context.md)

## Context

Before 1.0.0 there are no installations but the maintainer's, whose devices all run 0.48.12 or later and who makes a new backup almost every milestone. Reading what older versions wrote kept paths alive that bind less than the current formats: sealed backup parts of format 1 (bound to nothing, before 0.41), envelopes of version 1 (outside fields not bound, before 0.48.12), backup files of version 1 (before 0.42), and joins with a device that neither asks for (`seal: 2`) nor makes (`v: 2`) an answer bound to the join (before 0.48.12). Each such path is a way for a file to be read that the current format would refuse.

## Decision

- Backups and exports are read only in the form 0.48.12 writes: backup format version 2, private lists sealed in format 2 (bound to `backup|<list>`), envelopes of version 2. What 0.48.12 writes was checked against its code (`BACKUP_VERSION` 2, `SYNC_VERSION` 2, `sealText` with a context gives format 2); anything 0.48.12 writes still reads.
- Anything older is refused with one message, in every path (an import, adding an automatic backup, the import dialog, an envelope): the backup was made by a Tab-Bat older than 0.48.12 and can no longer be read; make a new backup with the current version. A sealed part of format 1 says so only when the key fits (another key: locked, as ever); one such part refuses the whole backup, before anything in the tree changes.
- Joining a storage location or a private list takes only requests with `seal: 2` and answers with `v: 2`, exactly as 0.48.12 writes them. A device with the key refuses an older request at "Check" (and at approving), before anything goes out for it; a new device that gets an older answer stops waiting and says so (the list join keeps saying it until it is cancelled or runs out). The message (`join-older`): the other device runs a Tab-Bat older than 0.48.12; update it there, then start again.
- Not affected: the import from Tabs Outliner and from bookmark files, the local database's schema upgrades, and the sync of live data in storage locations (its own rules in 0019).

## Consequences

- A backup made before 0.48.12 cannot be restored; open it in Tab-Bat 0.48.12 to 0.48.x (which still read it) and make a new backup there, if one is ever needed.
- From 1.0.0 on, a format change needs a reader for the format before it again, as other installations exist then.
