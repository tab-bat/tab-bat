# 0013. Settings and Labs

Where settings live, how they reach other devices, what is held back for a look, how the settings page is laid out, and the experiments in Labs.

## Context

Background, tree window, popup and settings page all need the settings, and people want the same settings on their other devices. Settings arriving from elsewhere must not lower a protection unasked: whoever holds only the storage key may at most add. The settings page had grown into one long column; settings that belong together sat apart, and nothing showed which settings travel. Some changes (how a large tree feels, whether its scrollbar follows the mouse) can only be judged on the user's own data, so they need a way to be tried without being the default.

## Decisions

### Where settings live

- Settings live in `storage.local` (`src/lib/settings.ts`). Every part watches them; changes apply at once, without a save button.
- When a setting is renamed in code, its storage key stays, so stored values survive.
- Values from outside are checked per key ([0006](0006-data-from-outside.md)).
- A new setting is either device-only or added to the portable group of its section, with a validator.

### How settings travel

- Settings sync automatically only through Tab-Bat's storage locations (encrypted, also between Chrome and Firefox), per group. Per setting, the one changed last wins.
- By hand they travel as a settings file or a setup code (`TBS-…`), with a preview of what changes.
- Never synced: keys, access to storage locations, device id and name, window positions. A file or setup code carries the access to storage locations only when asked, encrypted with a password.
- Tab-Bat does not write to the browser's own sync (`storage.sync`). It reads it once, on the first start of a version without that route, where it was switched on (`settingsSync.enabled`): it takes over what is newer or missing here for the chosen groups, then removes its entries there (`tb:…`) and the switch (`retireBrowserSync` in `src/lib/background/settings-sync.ts`). A failure removes nothing, so the next start tries again. This takeover goes once the code no longer needs it.
- Moving settings between two Chrome profiles without a storage location takes a file or a setup code.
- 2026-12-03 (#170): the access in a file or setup code includes the Tab-Bat server (address, token, switched on or off) beside WebDAV, the folder and the key, inside the same encrypted part; nothing of its state here (status, errors) goes along. It is an optional field of the encrypted access, and the file stays version 1: files without it read as before, and older versions read the access by its known fields only (`syncAccessOf`), so they leave the server out instead of refusing the file. Raising the version was rejected, as older versions would then refuse the whole file, settings and WebDAV included, for a field they can skip. Taking it over works like connecting the server in its section (the address asked for in the click, together with the WebDAV address; one switched off comes along off, without asking); the preview names the server, and a different server set up on the device (another address or token) is named before it is replaced, as a WebDAV location is. The same server stays as it is, and an access without a server leaves the device's own.
- 2026-12-03 (#178): an access that names no file location (no WebDAV, no folder: only a Tab-Bat server) is written under a field of its own, `serverAccess`, beside the settings instead of `access`; same encryption, same file version. 1.0.0 knows no server and reads only `access`: such an access would be one to no storage location there, and taking it over would replace that device's key and its WebDAV address and login by nothing. With the second field 1.0.0 takes the settings and leaves its sync as it is; 1.1.0 reads either field. Taking such an access over leaves the WebDAV location and the folder of the device as they are and brings the server, and with a key the key and its kind of encryption. When the key changes, the preview names the storage locations of this device that stay (its file locations, or its server when the file has none). Only unreleased builds since #170 wrote a server-only access under `access`; a 1.0.0 device that takes over such a file still loses its WebDAV setup and key. Raising the file version only for this case was rejected: 1.0.0 would refuse the settings too.

### Changes that need a look wait for the user

- A change from a storage location that a settings file would be marked for (`changeWarning`: loses, asks less, cleans up sooner, reads pages) is not taken in. The setting stays as it is on this device, and the device does not write its older value back over the newer one in the storage location.
- The other direction (asking again, keeping more, cleaning up later, no page text) and all other settings sync as usual. A new setting with a warning in `changeWarning` is held back by the same rule, without further code.
- A held-back change is kept on this device (`settingsWaiting`: the value, its time and the name of the device it came from; settings only, nothing of a private window). The tree shows a notice, and the settings page shows it under "Settings from another device wait for you" with the same preview and marks as a settings file.
- "Take over" applies it with its time; "Keep mine" records the refusal (`settingsRefused`: the time of the value refused), so the same value is not offered again and a later change from elsewhere is. Both work per change or for all. A newer change replaces one waiting; a waiting change goes once the setting is changed here, the value is in effect here, or it was refused.
- Each device writes its name with its changes in the settings file, only to show where a change came from.

### The settings page

- Pages with a navigation on the left: "Settings" (by the question one asks: clicking and opening, new and moved tabs, the Tab-Bat window, appearance, search, lists, clean-up, private windows), "Data and devices" (where the backups are, this device, storage location, other devices, also sync these settings, backups, take along as a file, export), "Advanced" (Labs while there are experiments, reset settings, start over) and, after a line, "Keyboard shortcuts" and "What is new" ([0020](0020-news.md)), followed by "Developer" where it is shown ([0021](0021-dev-menu.md)). On a narrow page the entries go above the content.
- Links by hash: `options.html#data` shows a page; `options.html#sync` shows the page with that section and opens it. `src/entrypoints/options/pages.ts` lists every section a link may point to, and a test checks that each is on a page. An unknown hash shows the first page. All pages stay mounted and are only hidden, so nothing under way is lost by switching, and a search on the page has to search all of them.
- One sync group per section that can sync (`PORTABLE_GROUPS`): clicking, new tabs, window, appearance, search, clean-up, private, backups. A section that moves to another page needs no change to the groups. A group id this version does not know brings no keys and never stops anything.
- With a storage location set up, each section that can sync has a sync button at its heading (`aria-pressed`), the same choice as the ticks under "Also sync these settings"; both write it in one read-and-write step (`editValue`). Device-only sections show a device icon at the heading, single device-only settings after their label. Without a storage location neither icon shows.
- Every option shows its default, read from the stored item's fallback through `src/lib/setting-defaults.ts`; no text names a default by hand. "(recommended)" is left out where the recommendation is the default.
- 2026-11-28 (#133): the defaults for the first store version. On: the quick list at the toolbar icon ([0016](0016-interface.md)) and search in your own words (typos only from five letters on, exact matches first). Kept: unnamed windows show their sites, tabs below a dragged tab stay behind (as the browser does), docking off, and opening saved tabs in their Firefox container off, offered once instead ([0017](0017-browser-support.md)). Before the first store version a changed default is not migrated: an install that never set a setting gets the new default, one that set it keeps its choice.
- The two private-window questions and "open tabs moved into a closed window" travel: they are preferences, not private data.
- 2026-12-04 (#153): "Close the browser's empty start window" belongs to the group of "The Tab-Bat window" and travels, like "Open Tab-Bat when the browser starts": it says how the user wants a browser start to go, and a device where it should differ switches the group's sync off. It is not in `changeWarning`: the empty start window holds nothing to lose. 2026-12-05 (#153): no setting for opening the marked windows: marking a window "Open at start" is itself the choice, and a switch in front of it only made the mark wait (it never shipped, so nothing is migrated). The mark itself is a field of the entry (`openAtStart`), of this device only (`DEVICE_FIELDS`): never synced, as each device starts with windows of its own, and not taken over by an import or a restore (which would open another device's windows, or an older day's, at every start), nor by a copy, which would open a second time. Whether the hint about the closed start window was shown is of this device too.
- A backup overview shows one line per place with its last backup, from what Tab-Bat already notes.
- Hints that name a browser shortcut read the key bound here (`commands.getAll`) and link to the shortcuts page.
- 2026-12-03 (#131): each section with a sync group ends with "Reset to the defaults …" beside "More about it in the help", shown only while one of its settings differs from its default (`sectionChanges` in `src/lib/section-reset.ts`); the question lists each setting with its value and default. Not a third icon at the heading, which already carries the sync switch and the device mark. A section's reset and "Reset settings" are one way (`resetSettings` in `src/entrypoints/options/reset.ts`): the section's portable settings and its device-only ones (the backup into the download folder) in one write, then the access of a setting switched off goes back as its switch gives it back. Never the lists, the storage locations, keys, the device name or window positions, nor a setting whose default is a browser permission (the Firefox containers).
- The red "Start over" box is the last thing on the page "Advanced"; nothing comes after it. "Reset settings" stands right above it: both undo what was set up. A new destructive action for everything goes into that box.

### Labs

- Labs is a section of the page "Advanced"; where exactly does not matter, as long as "Reset settings" and "Start over" stay together at the end, "Start over" last (`src/entrypoints/options/pages/AdvancedPage.svelte`; `tests/browser/labs.test.mjs` holds that end). It holds experiments: new ways of doing something that may change or go away, each a switch with a one-line description of what it changes and, where known, what it may cost.
- An experiment is off unless the user switches it on. One that replaces something shipped on may start on and says "On at first".
- Only the user's own choices are stored (`labs` in `storage.local`, read through `labsOf` in `src/lib/labs.ts`, which checks the value and fills in each default). An experiment dropped from the code is ignored where it is still stored.
- Labs stays on this device: not in settings files, setup codes or storage locations, since an experiment may behave differently on another machine. "Reset settings" offers Labs as a part of its own.
- 2026-11-27 (#80): while there is no experiment, Labs is not shown: not its section on "Advanced", not its part in "Reset settings", not its part of the help (`LAB_IDS` empty in `src/lib/labs.ts`). The rest stays for the next experiment: the stored choices, `labsOf`, the section and the texts.
- A view that depends on an experiment waits until the choices are read, so a large tree is not drawn one way and then the other.
- What an experiment does is in the help (part "Labs") and in `docs/FEATURES.md` under "Labs".
- Graduating: an experiment that has proved itself (no open bugs against it, measured on real data, kept on by those who tried it for at least one minor version) becomes a normal part of Tab-Bat, always on or a normal setting with the stored choice carried over; its Labs switch goes.
- 2026-11-27 (#80): "Virtual tree" graduated: the tree is always drawn as a virtual list, also in the side panel ([0016](0016-interface.md)), and the nested tree is gone. "Skip drawing windows out of view" was dropped with it: it had no effect beside the virtual tree. Before the first store version nothing is carried over; the stored choices of both are ignored.
- Dropping: an experiment that does not prove itself is taken out with a line in the changelog; its stored choice is ignored from then on.

## Rejected alternatives

- Settings through the browser's own sync, next to the storage locations: two automatic writers of one setting, which can carry a setting back and forth ([PITFALLS](../PITFALLS.md)); and Chrome encrypts it end-to-end only with a sync passphrase of the user's own, so no secrets could go there anyway.
- Leaving Tab-Bat's entries in `storage.sync`, or dropping the route without taking over: entries read by nobody for good, or a setting lost.
- "Keep mine" stamping this device's value as changed now: it would undo, unasked, what the user set on purpose on the other devices.
- Taking a held-back change in with a notice and Undo: the question is dropped or the backups pruned before anybody reads the notice.
- Taking the marked settings out of sync altogether: the harmless direction is what a user wants to carry along.
- One long page by question, or sections grouped by where a setting applies: the first stayed one long page, the second split sections that belong together.
- A sync icon at every setting: more icons than meaning; the choice is per section.
- A menu that opens on narrow pages: four entries fit above the content.
