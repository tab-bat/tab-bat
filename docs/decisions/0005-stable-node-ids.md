# 0005. Stable node ids; open and saved are derived

Status: accepted

## Context

Browser tab and window ids change with every browser session and are reused. The tree has to survive restarts, sync and undo.

## Decision

- Every node has its own id (a UUID), independent of browser ids.
- Whether a node is open or saved is not a field: it is open while a browser id is attached (`chromeTabId`, `chromeWindowId`, `chromeGroupId`), saved when it is null.
- Storage is IndexedDB with a schema version. Browser events go through one serial queue; each change is saved before the next event is handled. Views get updates over a port.

## Consequences

- The service worker may stop at any time without losing anything.
- Anything tied to the browser (ids, split view, sound) is device-only and never synced or backed up (see 0016).
