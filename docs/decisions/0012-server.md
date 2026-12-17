# 0012. The Tab-Bat server

The self-hosted server that stores encrypted packs so that changes reach other devices within seconds: what it is, what it knows, its limits, and how a backup of it is put back.

## Context

Files in a folder or on WebDAV sync in rounds; people wanted changes to arrive within seconds. The server is run by one person for their own devices, and it must not become the one place whose loss loses data.

## Decisions

### An encrypted mailbox with one token

- A small self-hosted server (Node, SQLite, WebSocket; shipped as a Docker image) stores encrypted packs per list and device, removes duplicates, and announces new data over the WebSocket. It understands no content and sees only list ids and ciphertext.
- Access is one token per server plus the end-to-end key; no accounts. The token goes in the first WebSocket message, never in the address. Plain http outside the local network asks first and shows "not encrypted".
- The server learns which lists each device holds: the WebSocket hello names every list id of the device, also of hidden, locked and private lists, so that it can announce their changes. Besides that it sees what any storage location sees ([0011](0011-private-lists.md)).
- Whoever has the token can delete everything on the server; the README says so and recommends a proxy for rate limits.
- Every device keeps the full state locally and uploads again after a server loss; the server is not a single point of failure.
- Administration is a command line in the container, not the extension.

### The published image (2026-12-02, #132)

- The image is published on the GitHub Container Registry, `ghcr.io/tab-bat/tab-bat-server`, for `linux/amd64` and `linux/arm64`: free for a public repository, next to the code, no account of its own. The Dockerfile stays for those who build it themselves.
- The server has a semantic version of its own, independent of the extension's: a patch for fixes, a minor version for something new, a major version only when installations that worked with it before stop working with it. It changes only when the server changes, and its changelog line names it ("The Tab-Bat server 1.1.0: …"; the server's tests check that `server/package.json` is the newest version named). The first published version is 1.0.0, like the extension's first store version, though the server did not change since 0.48.23: a 0.x image would look like a test version. Which installation works with which server is the protocol's business (`/v1/health` with its features and limits), not the numbers'.
- Servers are released with the extension's releases: a release tag builds the image when the server's version is not published yet. A version is never pushed twice. The tags of the major and minor version (`1`, `1.0`) and `latest` point to the newest version they cover and never go back; `1` is the one recommended, it takes every update that keeps working.
- Each image is signed with a GitHub artifact attestation (its build provenance): no keys to keep.
- 2026-12-17 (#350): the image is pushed by its digest, signed, and gets its version's tag last, so a version that is there was signed by the run that built it. A version found without a valid signature stops the run and is never signed afterwards: the provenance would name a build that did not happen, and nobody knows where that image came from. A run builds only the commit it belongs to (no input for another tag), because the provenance names that commit. The provenance of `1.3.0` was made under the old rule and names a commit of `main` (`7e53c51b`) instead of the one it was built from (`f8eb0084`); it is left as it is.
- The base image is pinned by digest; Dependabot proposes new ones.

### Validation and limits

- Strict validation (device names, pack numbers, sizes) and guardrails: no deleting root folders, an optional total size limit, payload and room limits, errors without details to clients.
- The file and body limits are settings (`MAX_FILE_MB`, default 4; `MAX_BODY_MB`, default 8, not below the file limit; each at most 256). An event may be as large as a file.
- A page of events ends after 500 events or once the data of its events pass the body limit, whichever comes first; the first event always comes.
- `/v1/health` reports `limits: {file, body, event, batch, pageEvents, pageBytes}` in bytes (the event limit in characters of its data), lists the feature `limits` and reports the server's `release`. A 413 answers `{error: 'too large', limit}`, also for an event whose data are too large.
- Installations size their requests and files by `limits` when the server reports them, and keep their own defaults (4 and 8 MB) for an older server.
- New endpoints must be safe to ignore for older servers, and the client says when a server is older.
- Outside Docker the server listens on `127.0.0.1` unless `HOST` says otherwise.

### The database id

- The database has a random id, made with it. Every page of events carries it as `db`, behind the token; an installation that sees it change reads from the start.
- A copy made by `tab-bat-server backup` gets a new id, and so does every restore (below), also the second from the same backup and one from a plain copy of the file. Only a copy put in place by hand keeps its id; the README recommends the commands.

### Putting a backup back

- A backup is put back with `tab-bat-server restore <file>`. Copying by hand is not a supported way: the server keeps its newest writes in a `-wal` file, which SQLite applies to whatever file has the name. The README and the message of a data file that cannot be opened name the command.
- The command refuses while a server has the data file open (asked through SQLite's own lock, which the server holds while it runs). Asking for the lock opens the data file once, which writes a leftover `-wal` into it, as at every start.
- The backup is read through SQLite and checked under another name before the data file is touched; a backup that cannot be read changes nothing. The backup file itself stays as it is.
- What is in place is moved aside with its `-wal`, not deleted (`<file>.replaced-<date>-<time>`): it holds what was written after the backup, and whoever runs the server decides when it goes ([0001](0001-foundations.md)).
- The command asks first, like the ones that delete; `--yes` skips the question. With Docker it runs in a container of its own while the server's is stopped (`docker run --rm -it -v … tab-bat-server tab-bat-server restore …`).

### Automatic backups (2026-12-08, #156)

- The server backs up its database by itself on a schedule (`BACKUP_EVERY_HOURS`, default 24, `0` off) into `backups/` next to the data file, with the same consistent copy as `tab-bat-server backup`, and keeps the newest `BACKUP_KEEP` (default 7). Anyone running it gets backups without a cron job around `docker exec`.
- A backup is named by its time in UTC to the minute (`tab-bat-2026-12-08-0300.sqlite`) and written under `.partial` first, renamed when complete. Pruning deletes only files with exactly that name in that folder; whatever else lies there stays ([0001](0001-foundations.md)).
- The schedule goes on from the newest backup in the folder, so a restart neither repeats one nor skips one; the first comes a minute after the start at the earliest.
- A backup that fails is logged and tried again an hour later, then after two, four and so on hours, but never later than it would have come without the failure (one interval after the first failed try, then every interval) (2026-12-09, #281): a passing fault costs an hour, not a whole interval (up to a year), and a full disk, which every try fills to the last byte before it fails, is not tried every hour for days. It never stops the server, and a failed one deletes nothing. A backup that was written counts as written: an older one that cannot be removed afterwards, or anything else that fails after it, is logged, not reported as a failed backup, and the next one comes one interval later.
- The clock is not trusted to have always been right (2026-12-08, #275). A backup named later than now (the clock was ahead) is neither counted among those kept nor deleted until that time, and the log names it once; so the backup just written is always kept. The next time comes from the newest backup named up to now, and a clock set back while the server runs moves the next time back with it: never a wait of the jump's length.
- The folder of the backups is made for the server's user only, and each backup readable by that user only (2026-12-08, #281). A file system that refuses such rights (FAT, exFAT, some shares) still gets its backups, as readable as the folder is (2026-12-08, #285).
- The backups do not count against `MAX_DATA_MB`: the limit is for what the devices store, and a backup must never make their sync fail for lack of space. The README says how much space they take (about the database's size times `BACKUP_KEEP`, and one more while a backup is written) and that a full disk stops new backups and keeps the old ones (2026-12-09, #281).
- Kept by number, the backups hold only damaged states `BACKUP_KEEP` intervals after a mistake nobody noticed (an emptied database); `stats` lists each with its size so that a sudden drop is seen in time (2026-12-09, #281). Keeping an older one as well was not chosen.
- A backup is written on the server's one thread: the server answers nothing while it runs (about two seconds for 300 MB on a fast SSD). The README says so (2026-12-09, #281).
- They lie in the same volume as the data; the README says to copy the folder elsewhere for a lost disk.
- 2026-12-08 (#276): a backup holds the database as it was, so also lists deleted or made private since and the devices' backups from before a cleanup ([0011](0011-private-lists.md)), until it rotates out. That is what a backup is for; the README, the privacy texts and the help say so where they list what keeps an old copy. Rejected: devices asking the server to drop or rewrite its backups (a token holder could then delete the server's safety net).

## Rejected alternatives

- Docker Hub for the image: easier to find, but an account of its own and pull limits; it can mirror the GHCR image later if people ask.
- The server's version following the extension's releases (the version of the release that last changed it): one series of numbers, but they say nothing about the server. An extension 2.0 that leaves the server alone would make its next small change 2.x, a major step that breaks nothing and that `:1` would never get; a server that breaks would need a major extension version.
- A tag of its own for server releases (`server-v*`): a second release routine; the version in `server/package.json` already says whether the server changed.
- Signing a version afterwards when the signing failed, with the digest of the failed run as an input: the provenance would still name the later run. Building again costs minutes, and nobody could pull the image that stays behind without a tag.
- Signing with cosign keys: keys to keep and rotate; GitHub's attestations need none.
- Accounts and per-user tokens: more to run and to secure; one person runs the server for their own devices.
- Only raising the default limits: moves the edge without telling anyone where it is.
- The database id in the open health answer: the installations need it where they read positions, behind the token.
- Telling the reader to delete `-wal` and `-shm` before copying a backup by hand: a manual step when things already went wrong, and the id stays a known one.
- Deleting what is in place on a restore: after the wrong backup, nothing of the newer state would be left.
- Asking the running server over its port whether it runs: says nothing when the command runs in another container or the server listens elsewhere; the lock on the file is where the two meet.
- The server restoring by itself when its file is damaged: which backup is the right one is not the server's to decide.
- Counting the automatic backups against `MAX_DATA_MB`: a backup would then make the devices' writes fail for lack of space, which is worse than the disk filling with backups the README warns about.
- Keeping backups by age (days) instead of by number: after the server was stopped for a while, pruning by age would delete all of them at the next start.
