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
- 2026-12-08 (#251): storage locations can disagree: one that was away when a list was made private or got a new key, or one only some devices use, still holds the list as it was. A private description no key here opens that is newer than every description of the list that opened here wins: the list is locked here as if no storage location had opened it (`unopenedLists` in `src/lib/lists/registry.ts`). One as old or older does not count; making a list private or giving it a new key always makes its description newer. Before, any storage location whose description opened kept the list unlocked, and the device read its new events with the wrong key in every round. Rejected: locking whenever any storage location holds a description no key here opens (a list made public again while a location was away would stay locked by that location's older private description).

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
- Making a list private does not reach older copies by itself: the automatic backups in the database, the files in the download folder and the daily backups of every device in the storage locations keep the list as it was (sealed only with the storage key) until they rotate out, unless the user asks for the cleanup below; the backups of a device that never comes back, or of one with a version before the cleanup request, stay, and so do a Tab-Bat server's own backups of its database ([0012](0012-server.md)). The confirmation says so.
- 2026-12-08 (#91): the confirmation offers a second, red way, "Make private and remove from older backups" (the existing dialog's second button, `chooseAction`; the focus starts on cancel). After the list is private, it takes what a backup holds of the list in the clear (its entries and its name; `withoutListInClear`) out of this device's automatic backups in the database, pinned ones included (their pin and name stay), and out of this device's own daily backups in the storage locations it syncs with (switched-on ones), each written back under its own name with the functions that write and read them (`uploadBackup`, `readLocationBackup`, `openBackupEnvelope`), between sync rounds. The rest of each backup, and a copy sealed with a key, stay. No device changes another device's backups, the download folder is never touched: the dialog says both, and that it cannot be undone. A backup that cannot be read, opened with the key here or written back stays as it was. The diagnostic log gets the counts only (`backups-cleaned`, `backups-clean-run`). Only for a list that is private when asked; the upgrade copies (`beforeUpgrade`) are not changed, as their backup is made with the lists as they are then, the list sealed. Rejected: a checkbox in the dialog (the shared dialog has none, and a second button is how it offers another way), cleaning other devices' backups (only a removal touches another device's files, [0010](0010-devices-snapshots.md); each device cleans its own, below), and the download folder (Tab-Bat does not delete files there).
- 2026-12-08 (#246): the cleanup is a job that runs until it is done, on every device. Choosing it stores a job per list on this device (`backupCleanupsSetting`, `src/lib/lists/backup-cleanups.ts`; the list's id, the storage locations still to do, the request to send and the newest request taken up, nothing of the list's content) before any backup is touched: a mark of work to do comes first ([0009](0009-sync-engine.md)). The automatic backups in the browser are cleaned at once; each storage location switched on then waits in the job and is cleaned on its own (`runCleanupJobs`, run by the sync engine): as soon as its own part of a sync round worked (opened, its key fits, its daily backup written; `placeReady` in `syncRound`), again after every full round and after a restart, until it is done. Amended 2026-12-08 (#246): one storage location that is slow or away never holds back another; each one's result is stored as soon as it is known, and a cleanup asked for while a round runs cleans at once the storage locations whose part of that round already worked (their backup of this round is written). A storage location is done when every backup of this device there was looked at: changed, holding nothing of the list, or one that cannot be changed here at all (sealed with a key this device does not have, or named for another time); one that cannot be listed, or with a backup that could not be read or written, waits and is tried again, its backups as they were. A storage location switched off or removed drops out of the job; a list that is gone or public again drops its job. Settings → Lists shows "Removing from older backups: waiting for <place>" while a part waits, and nothing once it is done; no button repeats it (rejected: a user expects "remove" to happen without checking and clicking again).
- 2026-12-08 (#246): the request goes to the other devices in the list's own events, sealed with its key like them: an event of a node of its own without a kind (`type`), whose one field is the time it was asked for (`backupCleanupAt`). Such a node is not alive (`materialize`), so no version takes it into a tree, shows it (also not read only) or sends it as deleted; every version keeps it in the list's state and passes it on in snapshots, and versions before it ignore it (their backups rotate out). A device of this version that reads a newer request than the newest it took up (its time stamp) queues the same job for its own automatic backups and its own daily backups in the storage locations, once, for a list private there; the device that asked notes its own request as taken up once it is in a pack. It is sent with the list's next round where the list is read (active or read only); a list not loaded on the asking device sends it once it is loaded. Rejected: a field in the list's description (`secret.json`): it is last-writer-wins and written whole by older versions, so a rename there could drop the request before a device saw it.

## Rejected alternatives

- Devices without the new key lose the list: conflicts with keeping when in doubt.
- Sealing the automatic backups with the passphrase too: they are made all the time, without a passphrase at hand.
- Importing the copy into the old list id: with a key other than the one the other devices use, the list would lock everywhere.
