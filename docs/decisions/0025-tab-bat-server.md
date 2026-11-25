# 0025. The Tab-Bat server: an encrypted mailbox with one token

Status: accepted

## Context

Files in a folder or on WebDAV sync in rounds; people wanted changes to arrive within seconds.

## Decision

- A small self-hosted server (Node, SQLite, WebSocket; shipped as a Docker image) stores encrypted packs per list and device, removes duplicates, and announces new data over the WebSocket. It understands no content and sees only list ids and ciphertext.
- Access is one token per server plus the end-to-end key; no accounts. The token goes in the first WebSocket message, never in the address. Plain http outside the local network asks first and shows "not encrypted".
- Strict validation (device names, pack numbers, sizes) and guardrails (no deleting root folders, optional total size limit, payload and room limits, errors without details to clients).
- Every device keeps the full state locally and uploads again after a server loss; the server is not a single point of failure.
- Administration is a command line in the container, not the extension.

## Rejected alternatives

- Accounts and per-user tokens: more to run and to secure; one person runs the server for their own devices.

## Consequences

- Whoever has the token can delete everything on the server; the README says so and recommends a proxy for rate limits.
- The server learns which lists each device holds: the WebSocket hello names every list id of the device, also of hidden, locked and private lists, so that it can announce their changes. Besides that it sees what any storage location sees (see 0020).
- New endpoints must be safe to ignore for older servers, and the client says when a server is older.
