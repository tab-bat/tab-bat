# 0098. The import reads a storage location's daily backup

Status: accepted; completes the last point of [0011](0011-automatic-backups.md)

## Context

Every device writes one backup a day into each storage location (0011), as an envelope: packed, and sealed with the storage key if the location has one, bound to its kind, device and time ([0057](0057-join-answers-and-envelopes-bound-to-context.md)). Nothing in Tab-Bat read such a file back: the import took only the export's format and refused it, and by hand it cannot be opened. The one older copy outside the browser could not be used.

## Decision

- ⋯ → "Import (Tab-Bat or Tabs Outliner) …" recognizes a storage location's file by its format and hands it to the background, which opens it (`openBackupEnvelope`): with the key typed in, else with the storage key on this device; a file written without a key opens without one.
- When no key here fits, the view asks for the key and tries again, until it fits or the user gives up. A typed key is used for that file only; it is not kept, and it does not become the storage key of this device.
- What comes out is a backup like any other and goes the import's usual way: checked (`parseBackup`), its windows offered for choosing, added or replacing with the backup before it. Private lists inside stay sealed with their own keys and are opened by the import's existing step.

## Rejected alternatives

- A part "In the storage location" in the list of automatic backups, per device and day: the better way to find a file, but it needs every kind of storage location listed and read from the tree window (folder access that may have to be asked for again, WebDAV, the server), with their errors. The import needs none of this, and also works when the device no longer has the storage location set up (after a reinstall or on a new device), which is when this backup is needed most. The list can be added on top of the same function later.
- No longer writing the daily backup: the lists in a storage location follow every deletion that syncs; the daily backup is the copy that does not.

## Consequences

- The user has to find the file (`backups/<device id>/<time>.json` in the folder of a local or WebDAV storage location). FEATURES and the help say where.
- A Tab-Bat server keeps these backups in its database, not as files: they cannot be picked this way. Reading them needs the list from the rejected alternative, or a download in the server's tools; open until then.
- A file sealed under a key that is lost stays closed.
- The file goes from the view to the background in one message; a browser that refuses a message this large answers with an error, and nothing changes.
