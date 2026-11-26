# 0026. Settings: watched in storage, portable without secrets

Status: accepted; the route through the browser's own sync superseded by [0080](0080-settings-sync-only-through-storage-locations.md)

## Context

Background, tree window, popup and settings page all need the settings. People also want the same settings on their other devices.

## Decision

- Settings live in `storage.local` (`src/lib/settings.ts`). Every part watches them; changes apply at once, without a save button.
- When a setting is renamed in code, its storage key stays, so stored values survive.
- Portable settings can travel: through the browser's own sync (per group, optional), through Tab-Bat's storage locations (encrypted), or as a file or setup code (`TBS-…`) with a preview of what changes. Per setting, the one changed last wins.
- Never through the browser's sync: keys, access to storage locations, device id and name, window positions. A file or code carries the access to storage locations only when asked, encrypted with a password.
- Values from outside are checked per key (see 0013).

## Rejected alternatives

- Secrets in the browser's sync: Chrome encrypts it end-to-end only with a sync passphrase of the user's own.

## Consequences

- A new setting is either device-only or added to a portable group, with a validator.
