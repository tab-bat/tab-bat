# 0044. The Tab-Bat server follows a new key like the other storage locations

Status: accepted; extends [0014](0014-storage-locations.md) and [0025](0025-tab-bat-server.md)

## Context

When the key changed on a device, the local folder and WebDAV followed it, but a connected Tab-Bat server did not: it kept its key check and was written to only when it had none. The server then stayed at "key changed" for good on that device, with no step in the settings that fixed it.

## Decision

- After a key change, the server is one of the places that follow, with the same rule as a folder or WebDAV: a server holding only this device's files (its backups, its note) gets the new key check, and those files are set aside into `_removed/<device>--<time>/`, never deleted. A server with lists or other devices' files keeps its key and is reported, with the step that works there: "Create a new key for all devices …".
- "Create a new key for all devices …" writes the new key check to the server too, before any other place, so that an unreachable server stops it before the other places have the new key.
- The server's files lie at its root (folder `''`), and it moves only below one of its top folders and never removes a top folder. Where a store cannot move a folder as a whole, it is copied file by file and then what is in it removed; the copy comes first. The server itself is not changed: older servers work the same.

## Rejected alternatives

- Overwriting the server's key check whenever this device has another key: other devices' lists there would no longer open and could look deleted (see 0014: no new key silently).
- Dropping this device's old files on the server instead of setting them aside: against 0003; they are the only copy of old backups there.
- A new server endpoint to move a top folder: older servers would refuse it, and copying needs nothing new.

## Consequences

- On the server, `_removed/` holds what was set aside, as in a folder; it is tidied after 30 days like there.
- A server not reachable while the key changes stays at "key changed" until the key is changed again with it reachable.
- Files sealed with the old key stay readable for whoever still has that key: other devices' daily backups until they rotate out, and what was set aside into `_removed/` for its 30 days. A new key protects what is written from then on, not what is already there.
