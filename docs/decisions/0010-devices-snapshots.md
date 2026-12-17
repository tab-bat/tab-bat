# 0010. Devices, snapshots and tidying up

Who the devices in a storage location are, how one is removed, and how snapshots let event logs be tidied up.

## Context

Every browser profile with Tab-Bat is a device. Profiles get copied, extensions reinstalled, and old devices pile up. Event logs grow forever, and a new device would have to read all of them. A removal or a tidying up that one device does must hold for the others too, and must not lose events someone still needs.

## Decisions

### Device identity and notes

- Each installation has a device id and a name, shown as "Name · Browser". Each device writes an encrypted note into the storage locations it uses (name, browser, version, last seen, open windows, active lists, and the lists it reads: `reads`, active or read only, with their key), at changes and every 5 minutes (`PRESENCE_AGAIN_MS`). After 12 minutes without a note (`PRESENCE_FRESH_MS`) it counts as gone, after 30 days (`IN_USE_MS`) as stale.
- A device keeps its id after a crash of the computer (2026-12-16, #371). The browser's storage then goes back to an earlier state, while the note, the packs and the snapshots sent stay in the storage locations. Going on under the same id writes over no pack, and this device's packs from before the crash are read back ([0009](0009-sync-engine.md)). A number tidied away can be used again with other content, by a copy or after a crash while that place was away. This holds for a crash that takes the tree and the lists' records back together; one without the other is another case (#372). A new id would leave the old device behind, and tidying up would wait for it until the user removed it.
- A note names the browser session that wrote it (`run`, a random id, and `lasted`, for how long it wrote notes, at most 5 minutes counted between two, so that a clock put right is no long session). Another installation uses this id (a copied profile), and this device takes a new one, when a note says what no crash explains:
  - in a place this session wrote to, a newer note of another session (a crash would have ended this session);
  - a newer note than this device's last own write as remembered, from a session it does not know that wrote for 10 minutes or longer (`SETTLED_MS`): a crash loses only the last moments;
  - a second such note from shorter sessions within 30 days (`STRANGER_MS`). The first is only noted and written over: a crash right after the browser started looks the same.
- The old id stays with the other installation, so nothing of it is removed.
- Known limits. Not recognized: a copy used only for less than 10 minutes at a time and less than once in 30 days, never while the other runs. Taken for a copy though it is none: two crashes within 30 days, each before the id of the new session reached the disk; a browser profile put back from an older disk image or backup; a clock that was ahead in an earlier session and is right now, when a cloud folder puts the note from then over the new one. Such a device gets a new id and loses nothing by it.
- Until a copy is recognized (the next note when both run), both write under one id. A pack number taken by the other is never written over, and what the other wrote is read. They share, and take from each other: the snapshot file of each list (the last one written stays), the daily backups in the storage locations (the newest 14 of both together), and the device note (others see the open windows of the one that wrote last).
- The time of the last own write and the sessions have their own storage keys and are stored before writing. Versions up to 1.5 write no `run`, ignore it, and take a new id at the first newer note: a copy on such a version steps aside by itself.
- A storage key never gets a new meaning; a new meaning gets a new key.
- Folders starting with `_` are never devices.

### Removing a device

- Removing a device is an explicit click; touching another device's files happens only on such a click.
- It writes a mark in place of its note (`devices/<id>.json`, sealed like a note): up to which of its notes, by their own time (`seenAt`), it is removed. Each storage location is handled on its own; one that fails does not stop the others and is tried again in a later round.
- Removing a device keeps its snapshots: they may be the only cover of events already tidied up.
- A device that finds such a mark takes the removal over: it does not show that device, does not report it as waited for, and does not hold the server position back for it.
- A note of a removed device that is not newer than the mark (a location the removal did not reach) is replaced by the mark in a later round. A note newer than the mark (the device was in use after all) takes its place: the device is back everywhere. Both times come from the removed device's own clock.
- At a gap in a removed device's packs, a covering snapshot is tried first, as for any device. Without one, the later packs are taken in, but the cursor stays at the gap, so no snapshot of this reader claims what it never read. A pack that does not open is treated the same way.

### Snapshots

- Each device writes a snapshot of each list after 50 packs or once a day (`SNAPSHOT_AFTER_PACKS`, `SNAPSHOT_EVERY_MS`; `lists/<list>/snapshots/<device>`), with the original event times. A new device starts from the newest snapshot and reads only newer events.
- A device that writes a pack that jumps over numbers writes a snapshot in the same round ([0009](0009-sync-engine.md)).

### Too large for a place (2026-12-08, #84)

- Only a snapshot a place does not take whole is split (`src/lib/sync/split.ts`): one that fits stays one file in format 1, so that older versions keep reading it. A place does not take it when it says it takes less (the Tab-Bat server's `limits.file`, 4 MiB for a server that says nothing) or refuses it as too large (413, WebDAV). A local folder takes any size.
- Split, the sealed text of format 1 is cut into parts of at most 1 MiB (`MAX_PART_CHARS`, less for a place that takes less), each named by its SHA-256 (`snapshots/<device>/<sha>.part`). The file at the usual path becomes format 2 and only lists the digests in order. Older versions read format 1 only and skip a folder there: none takes a part, or the list, for a snapshot. They had no snapshot of that device in that place before either (it was refused).
- The parts go first, the list last; the parts of the snapshot before go only once the new one is complete (also when the new one is written whole). A reader that misses a part, or finds one whose digest differs, has no snapshot of that device there: as for one that cannot be read, nothing is taken in, it fills no gap, starts no device and counts for no tidying up. Never a part of one.
- Sealing is as before, over the whole text; the digests also catch a part of another snapshot in a place without encryption. At most `MAX_PARTS` (256) parts and `MAX_JOINED_CHARS` are read; more is refused when writing, as a place would.
- The same holds for the daily backup of a storage location ([0005](0005-backups-import.md)).

### Tidying up

- Events of a list are pruned when every device that reads it (by its note's `reads`) has a snapshot there, this device included; the newest event of each device always stays. A note without `reads` (an older version) counts as reading every list.
- A device that loads the list later, or gets its key, fills the gap from the snapshots of the others: what was pruned is covered by every reader's snapshot. Counting too few readers is safe; counting too many only delays tidying up.
- A pack with events left out is not claimed by its reader's snapshot, so tidying up keeps it until every reader took it in whole ([0009](0009-sync-engine.md)). One event no version can read stops tidying up of that device's events until the device is removed.

## Rejected alternatives

- A new id after every newer note (up to 1.5): a crash of the computer gave a device a new id, a wrong message and a leftover device. With the device removing that leftover by itself, it would have touched the files of a copy still in use.
- Telling a copy by an id kept in the browser's storage: it is copied with the profile. Only the session storage is not.
- Reusing an old storage key for "last written": every device took a new id after an update.
- Deleting only the note to remove a device: other devices cannot tell a removed device from one whose note is missing, and a location that was away brings it back.
- Removing on a time of the removing device: a device whose clock is behind would stay removed after it came back.
- Deleting the snapshots with the device: they may be the only cover of tidied events.
- Reading past a gap in a removed device's packs: packs that come late are lost, and snapshots claim holes.
- Snapshots that restamp events: could bring deleted entries back.
- Splitting every snapshot above a fixed size, or all of them in a new format (#84): devices on older versions would lose snapshots they read today; only what no place takes is split.
- Parts named by their number: a reader between two snapshots could join parts of both; a digest as name and check makes that a missing part.
- Pruning only when every device with a note has a snapshot: events grow for good as soon as one device does not read the list.
