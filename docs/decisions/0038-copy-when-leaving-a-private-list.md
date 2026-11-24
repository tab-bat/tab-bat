# 0038. A copy taken along when leaving a private list

Status: accepted; supersedes the "Leave" part of [0020](0020-private-lists.md)

## Context

"Leave" took a backup sealed with the list's key and then forgot the key. Without the key written down and without another device that has the list, that backup, and the older automatic ones, could no longer be opened.

## Decision

- "Leave …" asks whether to take a copy of the list along as a file:
  - sealed with a passphrase (recommended and preselected): the key comes from the passphrase (PBKDF2-SHA-256, salt and rounds in the file). Importing it needs only the passphrase, not the list's key. The passphrase is kept nowhere.
  - not encrypted: allowed because it is the user's explicit choice, with a visible warning that the entries then lie in the clear on the disk.
  - no copy.
- The copy holds only that list, under a new id. Imported, it becomes a new private list with a new key, so it never clashes with the list that goes on on the other devices.
- The dialog shows the list's key to copy: the automatic backups (still sealed with it) need it.
- The automatic backup before leaving stays as in 0020.
- With a copy, the list goes only once the user confirms that the file is saved: a page cannot see whether the browser saved a download (cancelled "Save as", a full disk). The passphrase has at least 8 characters, and only an explicit "not encrypted" choice gives a copy in the clear. The file name does not name the list, since the download folder and history keep it in the clear.

## Rejected alternatives

- Sealing the automatic backups with the passphrase too: they are made all the time, without a passphrase at hand.
- Importing the copy into the old list id: with a key other than the one the other devices use, the list would lock everywhere.

## Consequences

- A file with too few or too many PBKDF2 rounds is not taken as passphrase-sealed (guessing too easy, or opening hangs).
