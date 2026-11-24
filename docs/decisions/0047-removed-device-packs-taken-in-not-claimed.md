# 0047. A removed device's packs are taken in, not claimed; its snapshots stay

Status: accepted; replaces the reading of a removed device's packs in [0042](0042-removed-device-leaves-a-mark.md) and refines [0039](0039-no-pack-passed-over.md)

## Context

A reader read past gaps in a removed device's packs without trying a snapshot, skipped packs that came late for good, and its cursor claimed them as read. Removing a device also deleted its snapshots, which may have been the only cover of events already tidied up.

## Decision

- At a gap in a removed device's packs, a covering snapshot is tried first, as for any device.
- Without one, the later packs are taken in, but the cursor stays at the gap: no snapshot of this reader claims what it never read. A pack that does not open is treated the same way.
- A removed device is not reported as waited for, and the server position is not held back for it.
- Removing a device keeps its snapshots.

## Rejected alternatives

- Reading past the gap: packs that come late are lost, and snapshots claim holes.
- Deleting the snapshots with the device: they may be the only cover of tidied events.
