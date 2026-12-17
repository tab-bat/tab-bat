# Tab-Bat server

A storage location for Tab-Bat that you run yourself: several devices share their lists
through it. It is a mailbox: it stores what the installations send it and tells them when
there is something new.
If a **key** is set in Tab-Bat, the lists, notes and settings arrive end-to-end encrypted: the
server cannot read tabs, titles or list names. What it still sees (device names on backups,
ids, sizes, times) is in [PRIVACY.md](../docs/PRIVACY.md#what-a-storage-location-still-sees). Without a key (encryption "none") sync works too, but titles and
addresses then sit **readable** in the SQLite file.

## The token

There is one token for everything: whoever has it can read (unless encrypted), overwrite and
delete all lists, backups and device notes on the server, including those of other devices.
Private lists protect reading, not deleting. Therefore:

- Only enter the token on your own devices, do not pass it on
- Use a random token, for example `openssl rand -base64 32` (the server does not start with
  fewer than 16 characters or with too few different ones)
- The random token is the protection: 16 or more random characters cannot be tried out. The
  server writes to its log, at most once a minute, how many requests it refused for a wrong
  token, so that you see somebody trying. A rate limit at the reverse proxy adds to it, but
  plain Caddy (below) has none built in

## Starting

The image is published on the GitHub Container Registry as `ghcr.io/tab-bat/tab-bat-server`,
for `linux/amd64` and `linux/arm64` (NAS, Raspberry Pi). The server has a version of its own,
independent of the extension's, and changes it only when the server changes: a patch for
fixes, a minor version for something new, a major version only when an installation that
worked with it would stop working. Tags:

- `1`: every update that keeps working, recommended
- `1.0`: fixes only
- `1.0.0`: exactly this version, updates only when you change it
- `latest`: always the newest, also across a major version

With Docker:

```sh
docker run -d --name tab-bat --restart unless-stopped \
  -e TAB_BAT_TOKEN="a-long-random-token" \
  -p 127.0.0.1:8787:8787 -v tab-bat-data:/data ghcr.io/tab-bat/tab-bat-server:1
```

With Docker Compose (`compose.yaml`; the token in a file `.env` next to it, see below):

```yaml
services:
  tab-bat:
    image: ghcr.io/tab-bat/tab-bat-server:1
    container_name: tab-bat
    restart: unless-stopped
    env_file: .env
    ports:
      - '127.0.0.1:8787:8787'
    volumes:
      - tab-bat-data:/data
volumes:
  tab-bat-data:
```

- `/data` holds the data (one SQLite file and its `-wal`), there is no configuration file:
  the settings are environment variables (below). Instead of a named volume, a folder of the
  host works too (`./data:/data`); it must be writable for user id 1000 (the image runs as
  user `node`) and lie on a local disk, not on a network share (SQLite can damage its file
  there).
- Each image carries a signed record of how GitHub built it from this repository:
  `gh attestation verify oci://ghcr.io/tab-bat/tab-bat-server:1 --repo tab-bat/tab-bat`.
  An image is signed before it gets its version. If the check finds no record for an image,
  do not run it, and report it (see [SECURITY.md](../SECURITY.md)). The record of `1.3.0`
  names a later commit than the one it was built from; `1.3.1` and newer are right.

To build it yourself instead: `docker build -t tab-bat-server .` in this folder, then
`tab-bat-server` in place of the image name, or `build: .` in place of `image:` in the
compose file.

`127.0.0.1:` keeps the unencrypted port open on your own computer only; from outside, access
goes through the reverse proxy with HTTPS (see below).

Without Docker (Node 26 or newer): copy `.env.example` to `.env`, fill in the token, then

```sh
npm ci --omit=dev
npm start
```

Without Docker the server listens on this computer only (`127.0.0.1`), for the reverse proxy
on the same machine. `HOST=0.0.0.0` opens it to the network, in plain HTTP: the token would
then travel unencrypted, so do that only behind a proxy with HTTPS.

`npm start` reads the `.env` by itself (it does not go into the repository). With Docker, the
same file works like this: `docker run --env-file .env …`.

| Variable        | Meaning                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------- |
| `TAB_BAT_TOKEN` | Access token that you enter in Tab-Bat (at least 16 characters, random)                         |
| `PORT`          | Port, default `8787`                                                                            |
| `HOST`          | Address it listens on, default `127.0.0.1` (Docker image: `0.0.0.0`)                            |
| `DATA`          | SQLite file, default `./data/tab-bat.sqlite` (Docker: `/data/…`)                                |
| `MAX_DATA_MB`   | Optional: from this much data on, the server accepts nothing more (507); empty or `0`: no limit |
| `MAX_FILE_MB`   | One file (snapshot, backup) or one pack at most, default `4`                                    |
| `MAX_BODY_MB`   | One request at most, default `8` (not below `MAX_FILE_MB`)                                      |

The automatic backups have settings of their own (see "Backing up").

A value that does not fit (`MAX_DATA_MB=500MB`, a `PORT` that is not a number, `BACKUP_KEEP=0`)
stops the server with a message. The limit counts the data in use: what devices tidy up or you
delete makes room again at once; `compact` (below) also gives the space back to the disk.

What is larger than `MAX_FILE_MB` or `MAX_BODY_MB` is refused (413, with the limit); raise them
if Tab-Bat reports a list or backup too large for the server (up to 256 each). A page of events
the server sends is cut at about `MAX_BODY_MB` as well.

Whether it is running: `curl http://localhost:8787/v1/health` shows version, capabilities and
limits, without a token. The Docker image checks this itself (`HEALTHCHECK`). Web pages cannot
read it (it sends no CORS header); Tab-Bat can, with its permission for the server's address.

## HTTPS

Use `https://` (and with it `wss://`): put the server behind a reverse proxy with a
certificate, such as Caddy (below). Over plain `http://` Tab-Bat asks first, since the token,
and without encryption the data, are then readable on the way.

```
tabbat.example.com {
  reverse_proxy localhost:8787
}
```

The token for the live connection goes as the first message, never in the address, so it
does not end up in a proxy's access log.

## Backing up

Everything is in one SQLite file (`/data/tab-bat.sqlite`). The server backs it up by itself,
once a day by default: a complete copy in `/data/backups/` (without Docker: `backups/` next to
the data file), named by its time in UTC, such as `tab-bat-2026-12-08-0300.sqlite`. The first
comes a minute after the start, unless the newest one there is younger than the interval; after
a restart the server goes on from the newest one. It keeps the newest seven and deletes older
ones, only files it wrote itself (exactly that name, in that folder): whatever else you put
there stays. A backup that fails (a full disk) is written to the log and tried again an hour
later, then after two hours, four and so on, but never later than it would have come without
the failure (by default 1, 3, 7, 15 and 24 hours after the first failed try, then once a day);
the server goes on. Backups named in the future (written while the machine's clock was ahead)
are neither counted among those kept nor deleted until that time comes, and the log names them
once: remove them by hand if they are not wanted. The folder and the backups can be
read by the server's user only; the data file has the system's usual rights, so on a machine
with other users (without Docker) limit them to the server's user as well.

| Variable             | Meaning                                                                     |
| -------------------- | --------------------------------------------------------------------------- |
| `BACKUP_EVERY_HOURS` | Hours between two backups, default `24`; `0` switches them off (up to 8760) |
| `BACKUP_KEEP`        | How many are kept, default `7` (1 to 1000)                                  |

The backups take about the size of the database times `BACKUP_KEEP` (`stats` shows both), on
the same disk, and one more while a backup is written: the oldest goes only once the new one is
complete. They do not count against `MAX_DATA_MB`: that limit is for what the devices store,
and a backup never makes their sync fail for lack of space. Keep enough room on the disk for
them. When the disk is full, no backup can be written and none is deleted: the backups stay at
the state of the day the disk filled, and the log line of each failed try is the only sign.
Make room then, for example by deleting the oldest files in `backups/` (lowering `BACKUP_KEEP`
alone does not help: older ones go only after a new backup was written).

While a backup is written, the server answers nothing: devices wait, or try again later, and
lose nothing. It takes about two seconds for a database of 300 MB on a fast SSD, many times
that on an SD card or a network disk. The image's health check waits 5 seconds for an answer:
a backup that takes longer, or a try that fills a slow full disk before it fails, can make a
check fail (three in a row mark the container unhealthy). The backups come every
`BACKUP_EVERY_HOURS` counted from the newest one, not at a time of day.

They lie in the same volume as the data, so they help when the database is damaged or a wrong
`restore` or `delete-list` went through, not when the disk is lost. They are kept by number,
so `BACKUP_KEEP` intervals after a mistake nobody noticed (a wrong `delete-list` or
`delete-device`) every backup holds the damaged state: `stats` shows the size of each, so that
a sudden drop is seen in time; copy a good one elsewhere before it rotates out. To keep copies
elsewhere, copy `/data/backups/` from time to time (a finished backup does not change any more;
one still being written ends in `.partial`), for example with
`docker cp tab-bat:/data/backups ./tab-bat-backups`.

What a backup holds: everything as it was at that time, including lists deleted or made private
since (as they were then, sealed only with the storage key, or readable without encryption) and
the devices' daily backups from before Tab-Bat's "Make private and remove from older backups"
cleaned them. Such old states go as the backups are replaced, after about `BACKUP_KEEP` times
`BACKUP_EVERY_HOURS` (a week by default), and copies made elsewhere keep them as long as those
copies exist. To be rid of them at once, delete the files in `backups/`; the server writes a new
one at the next time.

A backup at any other time, also while the server runs:
`docker exec tab-bat tab-bat-server backup /data/backup-2026-01-01.sqlite` (without Docker:
`npm run admin -- backup <file>`). Copying the `.sqlite` file itself is not enough while the
server runs: the newest writes are still in the `-wal` file next to it. If the server is
lost, the devices upload again what they hold: every list loaded on at least one device.
Lists no device loads, and the devices' daily backups on the server, are lost without a backup
of the server.

The daily backups the devices keep on the server (one per device and day) are put back one at
a time in Tab-Bat itself: ⋯ → "Backup from a storage location …" → "Add". That adds the windows
of one backup on the device and leaves the server as it is; `restore` below puts back the
whole server.

### Putting a backup back

If the data file is damaged, the server does not start and says so. Put the last backup in
its place with `restore`, while the server is stopped (with the same image as the server);
`stats` names the newest automatic one:

```sh
docker stop tab-bat
docker run --rm -it -v tab-bat-data:/data ghcr.io/tab-bat/tab-bat-server:1   tab-bat-server restore /data/backups/tab-bat-2026-12-08-0300.sqlite
docker start tab-bat
```

Without Docker: stop the server, then `npm run admin -- restore <file>`.

Do not copy the backup over `tab-bat.sqlite` by hand. After a hard stop (a kill, a power cut)
the files `tab-bat.sqlite-wal` and `tab-bat.sqlite-shm` of the old database are still next to
it, and SQLite applies them to whatever file has the name: the copied backup is then reported
as damaged as well, or its content is the old one again. `restore` takes care of that:

- it refuses while the server has the data file open
- it reads and checks the backup first; a backup that cannot be read changes nothing
- it moves what is in place aside instead of deleting it
  (`tab-bat.sqlite.replaced-<date>-<time>`, with its `-wal`); delete that when you no longer
  need it
- it gives the restored database a new id, every time. By the id the devices see that this is
  not the database they knew, read it from the start and send what they have that the backup
  lacks

The backup file itself stays as it is.

## Administration

A small command-line tool, next to the running server (if the data from the devices is
encrypted, the overview shows only ids and sizes anyway):

```
docker exec -it tab-bat tab-bat-server stats
docker exec -it tab-bat tab-bat-server delete-list <id>
docker exec -it tab-bat tab-bat-server delete-device <id>
docker exec -it tab-bat tab-bat-server compact
docker exec -it tab-bat tab-bat-server backup <file>
```

and, with the server stopped, `restore <file>` (see "Putting a backup back").

- `stats`: lists with events and size, devices with their last write, the devices' backups
  (how many, and in how many files), and the server's own backups, the newest first, each with
  its size
- `delete-list`: a list with its events. Devices that still have it write it back at the next
  sync; deleting it for good is done in Tab-Bat (Settings, Lists)
- `delete-device`: a device's note and backups (its part of the lists stays, it is their
  content)
- `compact`: gives the space of deleted data back to the disk (the file only shrinks then;
  `delete-list` and `delete-device` do it by themselves)
- `backup`: a copy of the data to a new file, also while the server runs (an existing file is
  never overwritten)

- `restore`: a backup in the place of the data; what was there is kept next to it

Deleting and restoring ask first; `--yes` skips the question. Without Docker: `npm run admin -- stats`
(with `DATA` as for the server; if the file does not exist, the tool aborts, except for
`restore`).

## API and development

The API is described at the top of `src/server.ts`. For development `npm ci`, then

```sh
npm test               # tests
npm run check          # type check
npm run lint           # ESLint
npm run format:check   # Prettier
```
