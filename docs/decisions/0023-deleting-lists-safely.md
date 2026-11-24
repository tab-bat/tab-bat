# 0023. Deleting lists safely

Status: accepted; extended by [0053](0053-a-begun-list-deletion-completes.md)

## Context

Deleting a list leaves a deletion mark in every storage location, and every device that reads it deletes the list too. A device cannot always see which other devices use a list: devices report only in the storage locations they use themselves.

## Decision

- Each list shows when it was changed last and on which device, read from the times of its events (they travel through every storage location, unlike device notes). The device list says "no device seen from here has it active", not "no device".
- Deleting a list that another device changed in the last 30 days, or that a visible device has active, warns and offers "hide on this device" first.
- A device where the list is in use (active and changed here in the last 30 days, or with open windows) does not delete it on a mark from elsewhere: it keeps it and asks "keep (for all devices)" or "delete here too". Keeping makes the list newer than the mark; it goes out again, and devices that deleted it get it back as a read-only list with all entries (events stay in the storage locations when a list is deleted).
- The deletion mark names the device that deleted it (sealed for private lists). Devices that delete show a notice with that device and the way to the backup.

## Rejected alternatives

- Trusting "active on no device": the device may simply not be visible from here.

## Consequences

- Deleting stays possible everywhere; it only asks where it may take something from someone.
