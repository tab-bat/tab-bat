# 0014. Storage locations instead of a service, end-to-end encrypted

Status: accepted

## Context

Users wanted their tree on several devices and a copy outside the browser, without an account with Tab-Bat and without the maintainers seeing anything.

## Decision

- Tab-Bat writes into a storage location the user chooses: a local folder (Chrome, File System Access; any cloud's sync program carries it), WebDAV (Nextcloud, most NAS), or a self-hosted Tab-Bat server (see 0025). Several can be connected at once; all behind one interface (`SyncStore`).
- Everything is compressed and encrypted on the device (AES-GCM, WebCrypto). One key per storage setup, shared by all connected locations: a generated 256-bit key (`TBK-…`, recommended) or a passphrase (PBKDF2). The key never goes into a storage location; a key check there makes a wrong key fail at once.
- A connected location never gets a new key silently; a key that does not fit asks for the right one. Files of this device found in a location with another key are set aside, never deleted.
- Every format carries a version; older ones are read, newer ones are reported.

## Rejected alternatives

- A hosted sync service with accounts: costs, trust, and data on someone else's server.
- `storage.sync` (too small), the downloads API (write only), FTP (not possible in browsers).
- Direct Dropbox, Google Drive and OneDrive: need registered apps and a fixed store id; a folder synced by their desktop apps covers them for now.

## Consequences

- The WebDAV client is hand-written (no XML parser in the background).
- Access to a WebDAV address or the server is an optional host permission, asked for in the click that connects.
- Lose the key on all devices and the data in the storage location is lost; the UI says to write it down.
