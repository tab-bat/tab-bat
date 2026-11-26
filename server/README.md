# Tab-Bat server

A storage location for Tab-Bat that you run yourself: several devices share their lists
through it. It is a mailbox: it stores what the installations send it and tells them when
there is something new.
If a **key** is set in Tab-Bat, everything arrives end-to-end encrypted; the server can then
read neither tabs nor names. Without a key (encryption "none") sync works too, but titles and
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

With Docker:

```sh
docker build -t tab-bat-server .
docker run -d --name tab-bat --restart unless-stopped \
  -e TAB_BAT_TOKEN="a-long-random-token" \
  -p 127.0.0.1:8787:8787 -v tab-bat-data:/data tab-bat-server
```

`127.0.0.1:` keeps the unencrypted port open on your own computer only; from outside, access
goes through the reverse proxy with HTTPS (see below).

With Docker Compose (`compose.yaml`):

```yaml
services:
  tab-bat:
    build: .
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

Without Docker (Node 24 or newer): copy `.env.example` to `.env`, fill in the token, then

```sh
npm ci --omit=dev
npm start
```

Without Docker the server listens on this computer only (`127.0.0.1`), for the reverse proxy
on the same machine. `HOST=0.0.0.0` opens it to the network, in plain HTTP: the token would
then travel unencrypted, so do that only behind a proxy with HTTPS.

`npm start` reads the `.env` by itself (it does not go into the repository). With Docker, the
same file works like this: `docker run --env-file .env …`.

| Variable        | Meaning                                                                 |
| --------------- | ----------------------------------------------------------------------- |
| `TAB_BAT_TOKEN` | Access token that you enter in Tab-Bat (at least 16 characters, random) |
| `PORT`          | Port, default `8787`                                                    |
| `HOST`          | Address it listens on, default `127.0.0.1` (Docker image: `0.0.0.0`)    |
| `DATA`          | SQLite file, default `./data/tab-bat.sqlite` (Docker: `/data/…`)        |
| `MAX_DATA_MB`   | Optional: from this much data on, the server accepts nothing more (507) |
| `MAX_FILE_MB`   | One file (snapshot, backup) or one pack at most, default `4`            |
| `MAX_BODY_MB`   | One request at most, default `8` (not below `MAX_FILE_MB`)              |

A value that does not fit (`MAX_DATA_MB=500MB`, a `PORT` that is not a number) stops the server
with a message. The limit counts the data in use: what devices tidy up or you delete makes room
again at once; `compact` (below) also gives the space back to the disk.

What is larger than `MAX_FILE_MB` or `MAX_BODY_MB` is refused (413, with the limit); raise them
if Tab-Bat reports a list or backup too large for the server (up to 256 each). A page of events
the server sends is cut at about `MAX_BODY_MB` as well.

Whether it is running: `curl http://localhost:8787/v1/health` shows version, capabilities and
limits, without a token. The Docker image checks this itself (`HEALTHCHECK`).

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

Everything is in one SQLite file (`/data/tab-bat.sqlite`). For a backup while it is running:
`docker exec tab-bat tab-bat-server backup /data/backup-2026-01-01.sqlite` (without Docker:
`npm run admin -- backup <file>`). Copying the `.sqlite` file alone is not enough while the
server runs: the newest writes are still in the `-wal` file next to it. A backup gets a
database id of its own, so that devices can tell it from the database they knew once it is put
back. If the file is damaged, the server does not start and says so; then stop the server and
copy the backup in its place. If the server is lost, nothing is lost: every installation has
the complete tree and uploads it again.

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

- `stats`: lists with events and size, devices with their last write, backups per device
- `delete-list`: a list with its events. Devices that still have it write it back at the next
  sync; deleting it for good is done in Tab-Bat (Settings, Lists)
- `delete-device`: a device's note and backups (its part of the lists stays, it is their
  content)
- `compact`: gives the space of deleted data back to the disk (the file only shrinks then;
  `delete-list` and `delete-device` do it by themselves)
- `backup`: a copy of the data to a new file, also while the server runs (an existing file is
  never overwritten)

Deleting asks first; `--yes` skips the question. Without Docker: `npm run admin -- stats`
(with `DATA` as for the server; if the file does not exist, the tool aborts).

## API and development

The API is described at the top of `src/server.ts`. For development `npm ci`, then

```sh
npm test               # tests
npm run check          # type check
npm run lint           # ESLint
npm run format:check   # Prettier
```
