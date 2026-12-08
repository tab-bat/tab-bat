# 0011. Private lists

A list sealed with its own key: how it is joined, when it counts as deleted or public, and how it is left. What may reach private data at all, and how entries leave a private list, is in [0002](0002-private-data.md).

## Context

- Some lists should exist only on some devices, and nobody with only the storage key should see even their name.
- Leaving a private list forgets its key. Without the key written down and without another device that has the list, the backups sealed with that key could no longer be opened.

## Decisions

### Key and sealing

- A list can be private: it gets its own list key. In the storage location its description says only "private"; name and archive size are sealed with the list key (`secret.json`), and so are its events and snapshots. Devices without the key do not see it at all.
- In backups and exports, private lists are always sealed with their own key and come back only into themselves.
- A new key (or private to public and back) clears its old events from every storage location; a location that was away is cleared when it is back, and nothing is read from it until then.

### Joining

- With an invitation (`TBL-…`, names only the list) and confirmation on a device that has the key (see [0007](0007-storage-and-keys.md)), or by entering the key.
- A key that is shown can always be shown again; when it is made, the interface says to write it down.

### Deleted, public, locked

- A private list counts as deleted only if the deletion is sealed with its own key.
- A private list counts as made public only with a mark sealed with its key (`secret.json` keeps it; the devices that made or saw it public keep the key for it). A device holding the key that finds a public description without that mark keeps the list private and writes its private description back, whatever the times say.
- A key that does not fit locks the list on that device: it stays, is not synced, and the settings say what to do. Unreadable means unsure, not deleted. A device that cannot open a private description never writes a public one over it: the list is locked there.

### Hiding and leaving

- "Hide on this device" keeps content and key.
- "Leave" takes an automatic backup (sealed with the list's key), forgets the key and removes the list here only; other devices keep it. The dialog shows the list's key to copy: the automatic backups need it.
- "Leave …" asks whether to take a copy of the list along as a file:
  - sealed with a passphrase (recommended and preselected): the key comes from the passphrase (PBKDF2-SHA-256, salt and rounds in the file). Importing it needs only the passphrase, not the list's key. The passphrase is kept nowhere and has at least 8 characters. A file with too few or too many rounds is not taken as passphrase-sealed (guessing too easy, or opening hangs).
  - not encrypted: allowed only as the user's explicit choice, with a visible warning that the entries then lie in the clear on the disk.
  - no copy.
- The copy holds only that list, under a new id. Imported, it becomes a new private list with a new key, so it never clashes with the list that goes on on the other devices.
- With a copy, the list goes only once the user confirms that the file is saved: a page cannot see whether the browser saved a download (cancelled "Save as", a full disk). The file name does not name the list, since the download folder and history keep it in the clear.

### What stays visible

- No protection against someone at the unlocked computer; the help says so.
- To whoever has the storage key (or reaches the location when it is not encrypted), and to the operator of a Tab-Bat server: the list's id and folder `lists/<id>/`, the flag "private", its change and deletion times, the number, size and write times of its packs and snapshots and which devices wrote them, and, in backups, a sealed entry with the list id and its size. Device notes name the ids of the lists active and read on each device, private ones included (tidying up needs to know who reads a list, see [0010](0010-devices-snapshots.md)); a note is written again as soon as these change. Name, archive size, windows and tabs stay sealed.
- Making a list private does not reach older copies by itself: the automatic backups in the database, the files in the download folder and the daily backups of every device in the storage locations keep the list as it was (sealed only with the storage key) until they rotate out; the backups of a device that never comes back stay. The confirmation says so.
- 2026-12-08 (#91): the confirmation offers a second, red way, "Make private and remove from older backups" (the existing dialog's second button, `chooseAction`; the focus starts on cancel). After the list is private, it takes what a backup holds of the list in the clear (its entries and its name; `withoutListInClear`) out of this device's automatic backups in the database, pinned ones included (their pin and name stay), and out of this device's own daily backups in the storage locations it syncs with (switched-on ones), each written back under its own name with the functions that write and read them (`uploadBackup`, `readLocationBackup`, `openBackupEnvelope`), between sync rounds. The rest of each backup, and a copy sealed with a key, stay. Other devices' backups are not touched (they rotate out), the download folder never: the dialog says both, and that it cannot be undone. A backup that cannot be read, opened with the key here or written back stays as it was, and a storage location that cannot be read is named: the settings page says how many changed and what was not. The diagnostic log gets the counts only (`backups-cleaned`). Only for a list that is private when asked; the upgrade copies (`beforeUpgrade`) are not changed, as their backup is made with the lists as they are then, the list sealed. Rejected: a checkbox in the dialog (the shared dialog has none, and a second button is how it offers another way), cleaning other devices' backups (only a removal touches another device's files, [0010](0010-devices-snapshots.md)), and the download folder (Tab-Bat does not delete files there).

## Rejected alternatives

- Devices without the new key lose the list: conflicts with keeping when in doubt.
- Sealing the automatic backups with the passphrase too: they are made all the time, without a passphrase at hand.
- Importing the copy into the old list id: with a key other than the one the other devices use, the list would lock everywhere.
