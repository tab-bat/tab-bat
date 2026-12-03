# 0015. Permissions and privacy declarations

Which browser permissions Tab-Bat holds and when it asks for them, the one privacy statement, and what the Firefox manifest declares about data.

## Context

Every permission is a warning at install time and a risk. With a WebDAV or Tab-Bat server as storage location, the lists (addresses, titles, notes, open windows) and daily backups leave the browser, encrypted by default; the stores require a privacy policy once user data is handled, and Firefox asks for a declaration of what data an extension sends. Mozilla's definition (Extension Workshop, "Firefox built-in data consent") counts any data handled outside the add-on or the local browser, with no exception for a destination the user sets up or for end-to-end encrypted data.

## Decisions

### Permissions

- Fixed permissions are those without which Tab-Bat cannot work, preferably ones without an install warning: tabs, tab groups, storage, unlimited storage, alarms; in Chrome also display info, favicons, side panel. Of these, Chrome warns for tabs ("Read browsing history") and tab groups ("View and manage tab groups"; checked 2026-12-03 with `management.getPermissionWarningsByManifest`), the others not.
- Everything else is optional and asked for in the click that needs it: access to a WebDAV or server address, access to all pages and `scripting` for the page search, downloads for backups into the download folder, `cookies` for Firefox containers ([0017](0017-browser-support.md)). When a feature is switched off, its permission is given back.
- Host permissions and kept optional permissions that nothing needs are dropped when a browser session starts, not on every start of the background: the settings page may hold access it has not saved an address for yet. The access keeper counts `scripting` (`permission:scripting`) and the Firefox data consent (`data_collection:browsingActivity`) like origins; it never touches the fixed permissions, nor `downloads` and `cookies`, which their own switches give back.
- New features need no new permission when possible (the address bar keyword needs none). A new permission is a decision of its own, with its justification for the stores.
- `scripting` is optional in both browsers. Switching the page search on asks for access to all pages and `scripting` in one `permissions.request` in the click (`pageTextAccess` in `src/lib/permissions.ts`); switching it off gives both back. The background reads a page only when the browser confirms both and the `scripting` API is there.
- 2026-12-03 (#171): a setting taken over from a settings file, a setup code or a change from another device that waits gets its access the way its switch does: asked for in the click on "Take over". Which portable setting needs what is one table (`accessNeeded` in `src/lib/portable-settings.ts`): today only the page search (all pages and `scripting`); the download backup (`downloads`) and the Firefox containers (`cookies`) do not travel. Everything is asked for in one `permissions.request`, together with the WebDAV and server addresses of an access and, in Firefox, the data consent: one prompt is all a click allows (Firefox strictly), so nothing is awaited before it, not even `permissions.contains`, and what is held already is asked for again (granted at once). A setting whose access is not there afterwards (refused, and not held from before) stays as it is on this device and is named, with where to switch it on; everything else is taken over. The addresses keep their rule: without them nothing is taken over. As a refused joint prompt does not say which part was not wanted, the next "Take over" of the same file asks for the addresses only and leaves those settings as they are, so that a user who wants the storage location but not the page search is not stuck. Rejected: switching the setting on without its access (the switch is on and nothing works, which is the bug); taking over the access with a refused prompt (an address without access cannot sync); one prompt per part (only the first is in the click).
- With the page search on and its access missing, nothing new is read and nothing is deleted: stored page texts stay and are still searched. The settings show a notice under the switch with a button that asks again, and the first view after a new browser session says it once. (This covers installs from before `scripting` became optional; it can go at the first store version.)
- Browser tests that need the page search add `scripting` next to `<all_urls>` to their copy of the extension (`extensionCopy({ permissions })`).
- 2026-12-02 (#143): `contextMenus` (Chrome) is a fixed permission, for "Tab-Bat: Add link to ›" in the browser's menu on links. It shows no install warning (checked with `management.getPermissionWarningsByManifest` in the test Chrome), so it is not made optional. Firefox already held `menus` for its tab strip's menu.

### One privacy statement

- One statement, used word for word in the README, the manifest comment and `docs/PRIVACY.md`, and as the base of the store texts: "Without a storage location everything stays in the browser; with one, your lists go, end-to-end encrypted by default, only to the place you set up. Nothing goes to the developer, no analytics."
- `docs/PRIVACY.md` is the privacy policy: what is stored where, what a storage location still sees despite the encryption, the diagnostic log, no account and no analytics, how to delete everything, and one justification per permission (with the single purpose for the Chrome Web Store).
- The release checklist asks that the manifest, the README, `docs/PRIVACY.md` and the stores' forms say the same. A new place that sends data outside the browser updates `docs/PRIVACY.md` and checks the Firefox declaration.
- The page-text search stays in 1.0, off by default, local only, never for private windows; `docs/PRIVACY.md` says so plainly for the review.

### Firefox data declaration and consent

- The manifest declares `data_collection_permissions: { required: ['none'], optional: ['browsingActivity'] }`. Nothing is needed to use Tab-Bat; addresses and titles reach a place outside the browser only when the user connects a WebDAV or Tab-Bat server. Not declared: `websiteContent` (page text never leaves the device), `authenticationInfo` (the WebDAV password and server token go only to their own server, as its login), `personalCommunications` (notes are the user's own notes on their tabs).
- Connecting a WebDAV location or a Tab-Bat server, or taking over a WebDAV or server access from a setup code (both addresses in one request), asks in Firefox for the address and `data_collection: ['browsingActivity']` in one `permissions.request` in the click (`sendingAccess` in `src/lib/permissions.ts`). Declined: not connected, with a message that names both. Chrome has no such consent and asks for the address only.
- The sync engine checks the consent next to the address before every round that sends. Without it that place pauses with the error `no-consent` and nothing is deleted, here or there; the other places go on. A server that is the only place and cannot be used says so as the sync's status.
- The consent is given back with the last WebDAV or server location, by the same rules as the addresses.
- The headless Firefox cannot answer the prompt: the browser test checks that Firefox knows the consent, does not give it at install, and accepts the request's shape. Granting, declining and taking back are unit-tested and need a check in a real Firefox before a release to addons.mozilla.org.

## Rejected alternatives

- Keeping `scripting` fixed: one more permission held for a feature that is off for most users.
- Switching the page search off when its access is missing: deletes the stored page texts, which the user did not ask for. Asking again by itself at the start: a request needs a click.
- `required: ['none']` alone in Firefox: does not match Mozilla's wording, under which handing data to a server outside the browser counts, whoever runs it. `browsingActivity` as required: every user would have to consent to what only users of a storage location do.
- Leaving the page-text search out of 1.0 to ease the review: it is useful, off by default and local.
- Asking for the data consent in a second prompt after the address: the click is gone after the first prompt. Keeping the consent once granted: Tab-Bat holds only what it uses. Stopping sync to all places without it: one place stops only itself.
