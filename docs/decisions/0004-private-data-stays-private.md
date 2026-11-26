# 0004. Private data stays private

Status: accepted

## Context

Tab-Bat sees private (incognito) windows if the user allows it. Their whole point is that nothing about them is kept. Tab-Bat stores, syncs, backs up, logs and indexes a lot, and each of these is a way for private data to leak.

## Decision

- What comes from private windows never reaches the database, sync or storage locations, backups, exports, the diagnostic log, the page search (which leaves out the tabs of every private list too, [0095](0095-the-page-search-leaves-private-lists-out.md)), caches (favicons are never fetched over the network for private tabs; for saved tabs of private lists see [0088](0088-saved-tabs-of-private-lists-load-no-icons-from-their-sites.md)) or the browser's own stores (the address bar search leaves them out).
- Only an explicit action of the user changes that: taking private windows into a list, or a private list that opens privately (see 0020, 0021).
- Every new place that stores or sends something checks this. A test feeds private browser events against fakes of all sinks and expects them to stay empty.

## Rejected alternatives

- Leaving private windows out of Tab-Bat entirely: possible, but users wanted to organize them while they are open.

## Consequences

- Reviews keep an inventory of all sinks.
- Diagnostic log entries go through `scrubPrivate`, which replaces identifiers of private nodes, windows and tabs.
