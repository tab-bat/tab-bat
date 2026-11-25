# 0056. Firefox containers: kept per tab, reopened on this device only

Status: accepted; adds a permission under [0029](0029-permissions.md)

## Context

In Firefox a tab lives in a container (Work, Banking, Multi-Account Containers), which decides its logins and cookies. Tab-Bat saved tabs without it, so a saved window opened every tab in the default container: logged out, or in the wrong container. The browser names a container by its cookie store id (`firefox-container-3`), which belongs to one browser profile; another device or profile may have another container under the same id, or none. Name, colour and icon would identify a container across profiles, but reading them needs the permission `contextualIdentities`, which Firefox does not allow as an optional permission, so every Firefox user would get it at install for a feature few use.

## Decision

- A tab keeps its container id in a field of its own (`container`), read from the browser's tab. Only real containers are kept: never the default store and never the store of a private window (`firefox-private`); private windows are not stored anyway ([0004](0004-private-data-stays-private.md)).
- The field is backed up and checked on import like any other ([0040](0040-backup-fields.md)), but not shared through sync: another device would open the tab in whatever container has that id there. Other devices open such a tab without a container.
- Opening a saved tab passes its container when the user switched on "Open saved tabs in their Firefox container" in the settings. That switch is the optional permission `cookies`, which Firefox needs to pass a container and grants without a prompt; switching it off gives the permission back. No container in a private window.
- A container that no longer exists: the tab opens without it, and its entry keeps the container (no data lost; the next opening tries again).
- No `contextualIdentities` permission: names, colours and icons are not read, the row shows no container colour, and nothing is matched by name across devices.

## Rejected alternatives

- Name, colour and icon per tab, matched by name on every device: needs `contextualIdentities` at install for every Firefox user.
- Sharing the id through sync: the same id may be another container on another device, which opens a banking tab with the wrong logins.

## Consequences

- A backup imported into another Firefox profile carries the ids of the profile it came from; with the switch on there, a tab may open in the container that has that id in the new profile.
- Not tried in a real Firefox with containers yet: whether `cookieStoreId` is on every tab without a permission and whether `permissions.request` for `cookies` needs no prompt are taken from the documentation.
