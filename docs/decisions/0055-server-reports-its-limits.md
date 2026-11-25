# 0055. The server reports its limits and its database; pages end by bytes

Status: accepted; adds to [0025](0025-tab-bat-server.md)

## Context

The server's size limits were constants the installations did not know: a page of events was limited by count only (one answer could pass V8's string limit and fail on every read), and a pack, snapshot or backup above a limit got a bare 413 on every round. The installations noticed a new or restored database only by a position beyond the newest, which a database that others had written to again does not show.

## Decision

- A page of events ends after 500 events or once the data of its events pass the body limit, whichever comes first; the first event always comes. Older installations already read until the newest position, so nothing changes for them.
- The file and body limits are settings (`MAX_FILE_MB`, default 4; `MAX_BODY_MB`, default 8, not below the file limit; each at most 256). An event may be as large as a file.
- `/v1/health` reports `limits: {file, body, event, batch, pageEvents, pageBytes}` in bytes (the event limit in characters of its data) and lists the feature `limits`; it also reports the server's `release`. A 413 answers `{error: 'too large', limit}`, also for an event whose data are too large (before: a 400).
- The database has a random id, made with it and given to a copy made by `tab-bat-server backup` anew. Every page of events carries it as `db`; an installation that sees it change reads from the start.
- Outside Docker the server listens on `127.0.0.1` unless `HOST` says otherwise.

## Rejected alternatives

- Only raising the defaults: moves the edge without telling anyone where it is.
- The database id in the open health answer: the installations need it where they read positions, behind the token.

## Consequences

- Installations size their requests and files by `limits` when the server reports them, and keep their own defaults (4 and 8 MB) for an older server.
- A database restored from a copy of its file made by other means than `backup` keeps its id; the README recommends `backup`.
