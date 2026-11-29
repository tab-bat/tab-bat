# 0010. Devices, snapshots and tidying up

Who the devices in a storage location are, how one is removed, and how snapshots let event logs be tidied up.

## Context

Every browser profile with Tab-Bat is a device. Profiles get copied, extensions reinstalled, and old devices pile up. Event logs grow forever, and a new device would have to read all of them. A removal or a tidying up that one device does must hold for the others too, and must not lose events someone still needs.

## Decisions

### Device identity and notes

- Each installation has a device id and a name, shown as "Name · Browser". Each device writes an encrypted note into the storage locations it uses (name, browser, version, last seen, open windows, active lists, and the lists it reads: `reads`, active or read only, with their key), at changes and every 5 minutes (`PRESENCE_AGAIN_MS`). After 12 minutes without a note (`PRESENCE_FRESH_MS`) it counts as gone, after 30 days (`IN_USE_MS`) as stale.
- If another installation wrote this device's note more recently (a copied profile), this device takes a new id. The time of the last own write has its own storage key and is stored before writing.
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

### Tidying up

- Events of a list are pruned when every device that reads it (by its note's `reads`) has a snapshot there, this device included; the newest event of each device always stays. A note without `reads` (an older version) counts as reading every list.
- A device that loads the list later, or gets its key, fills the gap from the snapshots of the others: what was pruned is covered by every reader's snapshot. Counting too few readers is safe; counting too many only delays tidying up.
- A pack with events left out is not claimed by its reader's snapshot, so tidying up keeps it until every reader took it in whole ([0009](0009-sync-engine.md)). One event no version can read stops tidying up of that device's events until the device is removed.

## Rejected alternatives

- Reusing an old storage key for "last written": every device took a new id after an update.
- Deleting only the note to remove a device: other devices cannot tell a removed device from one whose note is missing, and a location that was away brings it back.
- Removing on a time of the removing device: a device whose clock is behind would stay removed after it came back.
- Deleting the snapshots with the device: they may be the only cover of tidied events.
- Reading past a gap in a removed device's packs: packs that come late are lost, and snapshots claim holes.
- Snapshots that restamp events: could bring deleted entries back.
- Pruning only when every device with a note has a snapshot: events grow for good as soon as one device does not read the list.
