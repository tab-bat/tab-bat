# 0042. A removed device leaves a mark in place of its note

Status: accepted; reading a removed device's packs is replaced by [0047](0047-removed-device-packs-taken-in-not-claimed.md); replaces how removing works in [0024](0024-devices.md)

## Context

In [0024](0024-devices.md) removing a device deleted its note and its snapshots in the storage locations known to this device since the browser started, and stopped at the first delete that failed. A location that was away or failed kept the old note, and the device showed up again. That it was removed was known only on the device where it was clicked: the others kept waiting for its packs and could not remove it themselves, as they no longer saw it.

## Decision

- Removing a device writes a mark in place of its note (`devices/<id>.json`, sealed like a note): up to which of its notes, by their own time (`seenAt`), it is removed. Its snapshots go, as before. Each storage location is handled on its own; one that fails does not stop the others.
- A device that finds such a mark takes the removal over: it no longer waits for that device's packs and does not show it.
- A note of a removed device that is not newer than the mark (a location the removal did not reach) is replaced by the mark in a later round.
- A note newer than the mark (the device was in use after all) takes its place: the device is back everywhere. Both times come from the removed device's own clock, so a clock that is off elsewhere does not decide it.

## Rejected alternatives

- Deleting the note only (the rule before): other devices cannot tell a removed device from one whose note is missing.
- Removing on a time of the removing device: a device whose clock is behind would stay removed after it came back.

## Consequences

- Older versions read the mark as a note they cannot use and ignore it, as before for a deleted note.
- Removing still needs an explicit click; only the mark it leaves is acted on by other devices.
