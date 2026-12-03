# 0007. Storage locations and keys

Where Tab-Bat writes outside the browser, how it is encrypted, how a device gets the key, and which older formats are still read.

## Context

Users wanted their tree on several devices and a copy outside the browser, without an account with Tab-Bat and without the maintainers seeing anything. A storage location may be writable by someone else, so every file in it, and every step of handing over a key through it, has to hold up against a writer who has the place but not the user's trust.

## Decisions

### Storage locations

- Tab-Bat writes into a storage location the user chooses: a local folder (Chrome, File System Access; any cloud's sync program carries it), WebDAV (Nextcloud, most NAS), or a self-hosted Tab-Bat server ([0012](0012-server.md)). Several can be connected at once, all behind one interface (`SyncStore`).
- The WebDAV client is hand-written (no XML parser in the background).
- Access to a WebDAV address or the server is an optional host permission, asked for in the click that connects.
- 2026-12-03 (#172): a storage location can be forgotten on this device ("Forget this storage location …" in its section, "Forget all storage locations …" at the end of Data and devices), after a danger question that names it. Forgetting removes what this device keeps of it: the switch, the address, login, token and folder handle, its status and times, its line in "Where your backups are", what the lists' records know of it (how far they read and sent there, so that connecting again reads it as a new place), and the access the browser gave for its address (the Firefox data consent once no location that sends is left; never the page search's access to all pages). Nothing in the storage location is deleted, and no list here changes. The background does it, not the page: it is the one writer of the sync status, and a round running at that moment must not write the forgotten place back (the engine leaves it out of every status write until the place is set up again, and the records forget it between rounds). The key stays by default, as it is shared by all storage locations and devices; only "Forget all" offers to remove it, unticked, after showing it, and the background refuses that while a storage location is left. Forgetting is not part of "Reset settings" ([0013](0013-settings-labs.md)): a reset must never cost the sync or the key by accident. Rejected: deleting the files in the storage location too (other devices use them, and it is the copy that survives losing this device); removing the key with each place (the others still need it); writing the forgotten state from the page (a round running then would write the place back into the status).

### Encryption and the key

- Everything is compressed and encrypted on the device (AES-GCM, WebCrypto). One key per storage setup, shared by all connected locations: a generated 256-bit key (`TBK-…`, recommended) or a passphrase (PBKDF2). The key never goes into a storage location; a key check there makes a wrong key fail at once. With a key set, a file without encryption is rejected.
- Lose the key on all devices and the data in the storage location is lost; the interface says to write it down.
- 2026-12-02 (#158): connecting a storage location decides from its key check first (`placeKeyState`, `src/lib/sync/place-key.ts`): empty, this device makes the key; in use by other devices, or in use with another key than this device's, its key (or passphrase, as it uses) is asked for in the same flow, at the storage location, and nothing is written there until it is here and fits. A generated key can be shown again on any device that has it ("Show key"), like a private list's key: the next device needs it, and a key shown only once was lost for those who did not note it at that moment. Whoever can open the settings of a device can read the key from its storage anyway. A passphrase is never shown; a key made before 0.29.0 cannot be read back and is not shown until entered again.
- 2026-12-02 (#167): taking the key of a storage location in use with another key is one step for this device, wherever it is typed, the Tab-Bat server's section included: this device keeps that key (and its kind: a server used with a passphrase is joined with the passphrase, also on a device with no other storage location), and its other storage locations follow by the rule of a new key (below): one holding only this device's files gets the new key check, its files set aside; one with lists or other devices' files keeps its key and is reported. The server's own key check is only read there; the background still writes one only to a server that has none.
- 2026-12-03 (#186): a key check in a storage location binds a device without encryption too. Connecting with "None" to a storage location with a key check asks for its key (of the kind it uses), unless it holds only this device's own files (they and the check go aside); a round without a key writes nothing into a place with a key check ("place-encrypted"), and the server's section asks for its key then too. Removing the key here when connecting without encryption is asked first, as a danger question naming that the other devices and the files still need it. Rejected: keeping the key silently and only stopping to use it (a key kept for nothing, and the other locations would stay without a word).
- 2026-12-03 (#198): a storage location in use goes from encrypted to not encrypted only by a deliberate step: "Use this storage location unencrypted again …", offered in its section on a device set to "None" without a key where the place has a key check (as Tab-Bat 1.0.0 left it: choosing "None" there removed the key here and kept the check, so after the update every round refused the place). After a red question naming that it is for all devices, only `keycheck.json` goes, aside into `_removed/<device>--<time>/` (30 days), and the place connects plain. It is never done by itself: that is what #186 guards. The Tab-Bat server removes a single file at its root for it (feature `root-files`; never a whole root); an older server is named as such and nothing is copied. Rejected: removing a key check without the user (a device with the key would lose its place to plain text in silence), and deleting it outright (aside it can be put back by hand).
- 2026-12-03 (#190, #197): a key check that is there but cannot be read (a newer Tab-Bat, cut off, changed by a sync program, an empty file) is unknown, never none; only a file that is not there is none (`keyCheckThere`, one rule for every reader): connecting writes nothing there and says so, and the server's section makes no key for it. Only a place with nothing but this device's own files may get a new check; the unreadable one goes aside with those files.

### A new key

- A connected location never gets a new key silently; a key that does not fit asks for the right one.
- After a key change, every place follows by the same rule, the Tab-Bat server included: a place holding only this device's files (its backups, its note) gets the new key check, and those files are set aside into `_removed/<device>--<time>/` (tidied after 30 days), never deleted. A place with lists or other devices' files keeps its key and is reported, with the step that works there: "Create a new key for all devices …".
- "Create a new key for all devices …" writes the new key check to the server first, so that an unreachable server stops it before the other places have the new key. A server not reachable while the key changes stays at "key changed" until the key is changed again with it reachable.
- The server's files lie at its root (folder `''`); a move happens only below one of its top folders and never removes a top folder. Where a store cannot move a folder as a whole, it copies file by file and then removes what is in it; the copy comes first. The server itself needs nothing new for this.
- Files sealed with the old key stay readable for whoever still has it: other devices' daily backups until they rotate out, and what was set aside for its 30 days. A new key protects what is written from then on.

### Ciphertexts bound to their context

- Every sealed text carries its context as additional authenticated data (`tab-bat|<kind>|<list>|<device>|<number>`): packs, snapshots, list descriptions, secrets, device notes, settings and sealed backup parts (bound to `backup|<list>`). Sealed format 2. Every format sniffer (for example the check whether something looks sealed) must know all versions.
- A daily backup in a storage location (an envelope) binds its outside fields (kind, the writing device with its name, browser and version, the time) as additional data; envelope version 2. The import reads such envelopes ([0005](0005-backups-import.md)).
- A join's answer key comes from HKDF-SHA-256 over the ECDH output, with the join's context (the text its comparison code is made from) in `info`; the same context is the answer's additional data. A request says `seal: 2`, such an answer `v: 2`.
- Not bound, on purpose: the key check (binding it would make older devices see a wrong key) and the access block of a settings file (its key is made from a password with a fresh salt for that file alone, so there is nothing to swap it with).
- A sealed text of format 1 (bound to nothing) is refused where a context is expected. It still tells whether the key fits: another key is `wrong-key`, the right key `old-format`. Its content is never used.
- A refused file is handled like one that cannot be read, never as "not there" with a conclusion: a pack waits (a snapshot covers it), a snapshot does not count, a device note is passed over. Files the device itself writes are written anew in the current format: a list description or a private list's sealed description sealed with the key here (taken as not there, not as locked), the settings file (taken as empty).

### Joining a storage location or a private list

- Joining uses ECDH (P-256) through files in the storage location: request, offer, reveal, answer. The request contains only a hash of the new device's public key, which is revealed after the offer (commitment). No server is needed; any storage location both devices can write to works.
- Both devices show a short comparison code derived from both public keys and the context (which storage location or list, which request). Each side computes only with values it remembered itself.
- Both sides confirm: the device that hands out the key sends it only after the user compared there, and the new device opens the answer and keeps the key only after the user confirmed the same code on it too ("Same comparison code: confirm"). Until then the new device writes nothing but its request and its reveal.
- A received list key is kept only if it opens the list's description. Requests expire after 30 minutes; join files are validated.

### Which formats are read

- Only the current formats are read: backup format version 2 (`BACKUP_VERSION`, `src/lib/backup.ts`), sealed format 2, envelope version 2 (`SYNC_VERSION`, `src/lib/sync/format.ts`), joins with `seal: 2` and `v: 2`. That is what 0.48.12 writes. Every format says "newer Tab-Bat" for anything above, instead of guessing.
- Anything older is refused with one message in every path (an import, adding an automatic backup, the import dialog, an envelope): the backup was made by a Tab-Bat older than 0.48.12 and can no longer be read; make a new backup with the current version. A sealed part of format 1 says so only when the key fits (another key: locked); one such part refuses the whole backup, before anything in the tree changes.
- A join with an older Tab-Bat is refused (`join-older`): a device with the key refuses an older request at "Check" (and at approving), before anything goes out for it; a new device that gets an older answer stops waiting and says so. The message: the other device runs a Tab-Bat older than 0.48.12; update it there, then start again.
- Not affected: the import from Tabs Outliner and from bookmark files, and the local database's schema upgrades.
- From 1.0.0 on, a format change needs a reader for the format before it, as other installations exist then.

## Rejected alternatives

- A hosted sync service with accounts: costs, trust, and data on someone else's server.
- `storage.sync` (too small), the downloads API (write only), FTP (not possible in browsers).
- Direct Dropbox, Google Drive and OneDrive: need registered apps and a fixed store id; a folder synced by their desktop apps covers them for now.
- Overwriting a place's key check whenever this device has another key: other devices' lists there would no longer open and could look deleted. Dropping this device's old files instead of setting them aside: they are the only copy of old backups there ([0001](0001-foundations.md)). A new server endpoint to move a top folder: older servers would refuse it, and copying needs nothing new.
- Longer comparison codes without commitment: weaker and harder to compare.
- Comparing only on the device that hands out the key, or trusting the location's key check to reject a wrong key: the same writer can play the other side towards the new device and replace the key check too.
