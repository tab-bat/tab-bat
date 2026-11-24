# 0024. Devices: identity, notes and removing them

Status: accepted; removing a device is replaced by [0041](0041-removed-device-leaves-a-mark.md)

## Context

Every browser profile with Tab-Bat is a device. Profiles get copied, extensions reinstalled, and old devices pile up.

## Decision

- Each installation has a device id and a name, shown as "Name · Browser". Each device writes an encrypted note into the storage locations it uses (name, browser, version, last seen, open windows, active lists), at changes and every 5 minutes; after 12 minutes without a note it counts as gone, after 30 days as stale.
- If another installation wrote this device's note more recently (a copied profile), this device takes a new id. The time of the last own write has its own storage key and is stored before writing.
- Removing a device is an explicit click: it removes the note and the device's snapshots; its event folders wait for snapshots. Touching another device's files happens only on such a click. Folders starting with `_` are never devices.

## Rejected alternatives

- Reusing an old storage key for "last written": every device took a new id after an update.

## Consequences

- A storage key never gets a new meaning; a new meaning gets a new key.
