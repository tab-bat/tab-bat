# 0080. Settings sync automatically only through the storage locations

Status: accepted; supersedes the route through the browser's own sync in [0026](0026-settings.md)

## Context

Settings had four routes to another device: the browser's own sync (`storage.sync`, Chrome to Chrome, Firefox to Firefox), Tab-Bat's storage locations (a settings file, also between Chrome and Firefox), a settings file and a setup code (`TBS-…`). The first two wrote automatically, each with its own copy and times; a device using both could carry a setting from one into the other and back, which is the "two writers of one setting" in [PITFALLS](../PITFALLS.md). The storage locations already reach every device the browser's sync reaches, and more (Chrome and Firefox), encrypted with Tab-Bat's key; the browser's sync is end-to-end encrypted in Chrome only with a sync passphrase of the user's own.

## Decision

- Settings sync automatically only through Tab-Bat's storage locations (per group, as before). The one-time transfer by file and by setup code stays.
- Tab-Bat no longer writes to `storage.sync` and reads it only once: where the browser's sync was switched on (`settingsSync.enabled`), the first start of a version without the route takes over what is there for the chosen groups and is newer than here or missing here (per setting the one changed last wins, as the route did), then removes Tab-Bat's entries there (`tb:…`) and the switch (`retireBrowserSync`). A failure leaves the switch on and removes nothing, so the next start tries again. Where it was never switched on, `storage.sync` is not touched.
- The `storage` permission covers both areas; the manifest does not change.

## Rejected alternatives

- Keeping both automatic routes with a rule which one wins: two writers for one setting stay, and a setting can still go back and forth.
- Leaving Tab-Bat's entries in `storage.sync`: they would stay in the user's browser account for good, read by nobody.
- Dropping the route without taking over: a setting that reached this device only through the browser's sync, after its last start, would be lost here.

## Consequences

- Moving settings between two Chrome profiles without a storage location takes a file or a setup code.
- Removing the entries from the browser's sync reaches the other devices of that account; one still running an older Tab-Bat with the route on writes its settings there again, and removes them itself after its update. Nothing is lost: every device keeps its own settings locally.
