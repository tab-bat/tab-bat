# Security

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through GitHub: on the repository page, **Security → Report a vulnerability** (GitHub's private vulnerability reporting). Describe what an attacker can do, what they need for it (a storage location's key, the server's token, access to the browser profile, a file the user opens …) and the steps to show it. A proof of concept against your own test setup is welcome; please do not test against other people's servers or data.

The report stays private until a fix is released. Fixes go into a patch version; the changelog names the fix once it is out.

Supported: the newest version of the extension and of the Tab-Bat server. Older versions get no fixes.

## What Tab-Bat protects, and what not

What leaves the browser, and what a storage location still sees despite the encryption, is described in [docs/PRIVACY.md](docs/PRIVACY.md). The design is in the decisions, especially [0014](docs/decisions/0014-storage-locations.md) (storage locations, end-to-end encryption), [0019](docs/decisions/0019-ciphertexts-bound-to-context.md) (ciphertexts bound to their context), [0020](docs/decisions/0020-private-lists.md) (private lists) and [0025](docs/decisions/0025-tab-bat-server.md) (the server).

Known limits, not vulnerabilities:

- **Anything with access to the browser profile reads everything.** The keys (the storage key and the keys of private lists) are kept in the extension's database as extractable keys, so that they can be shown and handed to another device; the WebDAV password and the server token are kept as plain text in the extension's storage. Someone at the unlocked computer, malware running as the user, or a copy of the profile can read them. Tab-Bat offers no lock of its own; use the protection of the operating system and the browser profile.
- **Whoever has a storage location's key** can read and add to every list in it, except the private lists, which need their own key. **Whoever has the server's token** can delete everything on that server (the server's README says so).
- **A passphrase instead of the generated key** can be guessed offline by whoever can read the storage location, as the key check lies there. Use the generated key (`TBK-…`), or a long passphrase.
- **A storage location with encryption switched off** stores the lists as readable text.
