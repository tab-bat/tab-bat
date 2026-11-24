# 0020. Private lists with their own key

Status: accepted; the copy taken along when leaving is superseded by [0038](0038-copy-when-leaving-a-private-list.md)

## Context

Some lists should exist only on some devices, and nobody with only the storage key should see even their name.

## Decision

- A list can be private: it gets its own list key. In the storage location its description says only "private"; name and archive size are sealed with the list key (`secret.json`), and so are its events and snapshots. Devices without the key do not see it at all.
- Joining a private list: with an invitation (`TBL-…`, names only the list) and confirmation on a device that has the key (see 0022), or by entering the key. A key that is shown can always be shown again; when it is made, the UI says to write it down.
- A private list counts as deleted only if the deletion is sealed with its own key. A key that does not fit locks the list on that device: it stays, is not synced, and the settings say what to do. Unreadable means unsure, not deleted.
- Likewise, a private list counts as made public only with a mark sealed with its key (`secret.json` keeps it; the devices that made or saw it public keep the key for it). A device holding the key that finds a public description without that mark keeps the list private and writes its private description back, whatever the times say. A device that cannot open a private description never writes a public one over it: the list is locked there.
- A new key (or private to public and back) clears its old events from every storage location; a location that was away is cleared when it is back, and nothing is read from it until then.
- "Hide on this device" keeps content and key. "Leave" takes a sealed backup, forgets the key and removes the list here only; other devices keep it.
- In backups and exports, private lists are always sealed with their own key and come back only into themselves.

## Rejected alternatives

- Devices without the new key lose the list: conflicts with keeping when in doubt.

## Consequences

- No protection against someone at the unlocked computer; the help says so.
