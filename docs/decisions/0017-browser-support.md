# 0017. Browser support

Which browsers and systems Tab-Bat supports, how the code tells them apart, and what Firefox does differently, including its containers.

## Context

Tab-Bat is built with WXT for Chrome and Firefox from one code base. They differ in APIs and in what extensions may do. Edge, Brave, Vivaldi and Opera install the Chrome version but lack some of Chrome's APIs (the side panel, split view). Nobody runs Tab-Bat on a Mac or on Linux before a release; CI runs the unit tests on Linux and Windows, the release workflow once more on macOS and the browser tests in headless Chrome on Linux.

## Decisions

### What is supported

- Supported and tested: Chrome and Firefox. Edge, Brave, Vivaldi and Opera "should work, not tested". macOS and Linux are checked by the automatic tests only. The README's "Browsers and systems" table says so and is updated when that changes.
- Edge as a listing of its own (Edge Add-ons) is a later step, after the first store versions.
- Manifest V3 in both. Firefox has the fixed id `tab-bat@tab-bat` everywhere, local build and store alike (the data depends on it; it never changes), and a minimum version for tab groups.

### Telling browsers apart

- Checks for the browser live only in `src/lib/platform.ts`.
- What a Chromium browser offers is decided by the APIs present (`browserFeatures`), never by its name or by "not Firefox". A missing feature is left out (split view in the context menu) or says that it is missing (the side panel shortcut opens the tree window with a notice). A feature that uses an API only Chrome has checks for it in `browserFeatures` and names what happens without it.
- One exception: whether the browser hands out the icons of pages (`hasFaviconStore`) is decided by the build (Chrome or Firefox), because the `_favicon` address cannot be asked for beforehand; every Chromium browser gets the Chrome build's answer.
- Where Firefox lacks something, Tab-Bat degrades and says so: no display information (positions are not checked against screens), no favicon store, no `windows.onBoundsChanged` (positions are read on leaving a window), no local folder as storage location, no docking, no split view. Every feature says whether it works in Firefox, or names the limit.

### Firefox containers

- A tab keeps its container id in a field of its own (`container`), read from the browser's tab. Only real containers are kept: never the default store and never the store of a private window (`firefox-private`).
- The field is backed up and checked on import like any other ([0005](0005-backups-import.md)), but not shared through sync: another device or profile may have another container under the same id. Other devices open such a tab without a container.
- Opening a saved tab passes its container when "Open saved tabs in their Firefox container" is on. That switch is the optional permission `cookies`, which Firefox needs to pass a container and grants without a prompt; switching it off gives it back. No container in a private window.
- 2026-11-28 (#133): the switch stays off by default, because only a click may ask for the permission. When the tree window sees tabs in containers while the switch is off and was never answered on this device, a notice offers it once; its button asks for the permission in that click and switches it on, closing the notice is "no". Either answer, and using the switch in the settings, is remembered on this device (`containerOfferAnswered`), so it is not offered again; one replaced by another notice before an answer comes again in the next tree window (`src/entrypoints/tree/container-offer.ts`). Not in the side panel or sidebar, so it does not show twice.
- 2026-12-02 (#82): a tab in a container gets a neutral mark in its row (a box, tooltip "In a Firefox container"), open or saved, whether or not the switch is on: it says that a tab has logins of its own, which matters also when it is not opened there. No name and no color, as those need `contextualIdentities` (below). Firefox only: Chrome shows nothing, also for a tab whose field came with a backup from Firefox. Other devices' trees show none, as the field is not synced (`showsContainerMark` in `src/lib/tree/container.ts`).
- A container that no longer exists: the tab opens without it, and its entry keeps the container, so the next opening tries again.
- No `contextualIdentities` permission (Firefox does not allow it as optional, and installing an extension that has it switches Firefox's container feature on for every user): names, colors and icons of containers are not read, the row's mark shows no container name or color, and nothing is matched by name across devices.
- A backup imported into another Firefox profile carries the ids of the profile it came from; with the switch on there, a tab may open in the container that has that id in the new profile.
- Not tried in a real Firefox with containers yet: that `cookieStoreId` is on every tab without a permission and that `permissions.request` for `cookies` needs no prompt are taken from the documentation.

## Rejected alternatives

- Container name, color and icon per tab, matched by name on every device: needs `contextualIdentities` at install for every Firefox user, which also switches Firefox's containers on for all of them. To be looked at again if Firefox allows it as an optional permission.
- Sharing the container id through sync: the same id may be another container on another device, which opens a banking tab with the wrong logins.
