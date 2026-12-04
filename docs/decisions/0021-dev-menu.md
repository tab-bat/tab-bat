# 0021. The developer menu

A hidden page of the settings that triggers what otherwise needs a real update, a failing storage location or days of waiting: for testing a build, reproducing a report, and seeing what users see.

## Context

The line of what is new ([0020](0020-news.md)) shows only after a real update to a new milestone; the messages of a failing storage location only when one fails; the setup only on a fresh install; a big tree only with months of tabs. Testing these took a loaded build with a faked version, a broken network or a copied profile. Users should not stumble over such tools, and a hidden page must not become a back door to what the settings keep from view.

## Decisions

### Hidden, opened by clicking the version (2026-12-02, #169)

- In every build, on the settings page: seven clicks in a row on the version number (a `button` that reads as text; Enter counts as a click, so it is reachable without a mouse). A pause of more than two seconds starts counting anew. From four clicks before, a note beside it counts down, in a live region, and says when the menu opened (`versionClick` in `src/lib/dev-menu.ts`).
- In a test build (`X.Y.Z-dev`, `isDevBuild` in `src/lib/version.ts`) it is always there.
- Once opened it stays on this device, as the page "Developer" after "Keyboard shortcuts" and "What is new", until "Hide the developer menu" at its end. Stored per device (`devMenu` in `storage.local`): not synced, not in settings files or setup codes, as Labs ([0013](0013-settings-labs.md)). Its hash shows the first page while it is hidden.
- Not in the help and not in the news; described in `docs/FEATURES.md` for contributors. Its texts are in the translation system like all others (`src/lib/i18n/messages/devMenu.ts`).

### Hidden is not protection

- Nothing in it shows more than the settings or the help already do: no keys, logins or addresses of storage locations (the stored state shows times and the last problem only), nothing from private windows (the counts leave the private windows out; the diagnostic log is the one the help saves). Each new item checks this, as every new sink does ([0002](0002-private-data.md)).
- Its requests to the background are typed (`DevMenuMessage` in `src/lib/messages.ts`) and checked by `isDevMenuMessage` before they are handled: only fixed choices, no counts or ids from the page.
- What changes data asks first and goes through the paths everything else takes: the big tree is a new list of its own, filled by the import and removed by deleting the list (a pinned backup first); its id is stored only once it is filled. The backups are made as the automatic one and the one before an update are. A storage location made to fail is left out of one round before anything is read or written there, exactly as an unreachable one is ("Failed to fetch"), and the diagnostic log says it was the menu.
- What is new: the menu stores what a real update stores, the version updated from, or a range "from>to" (`rangePending` in `src/lib/news.ts`) whose news end at "to", also past the version running (2026-12-04, from the review of #209: to see a milestone's news before its release, while the build still has the version before; `newsUntil` in `src/lib/news.ts`). After a real update the line still ends at the version running ([0020](0020-news.md)). The line then comes as after an update and forgets it once shown; a real update to a new milestone replaces a range. "Show what is new" in the help only lists the news and touches nothing.
- Sample news, to see the line and the help's list with several versions. "Include sample news" (`devNewsSamples` in `storage.local`, beside `devMenu`; switched off with "Hide the developer menu") adds two made-up milestones, 0.98 and 0.99, titled "Sample: …", to what the line and the help show on this device (`withSamples` in `src/lib/news.ts`; anything stored but true is off). Their texts are in the menu's own messages (`sampleNews` in `src/lib/i18n/messages/devMenu.ts`), not among the real news, so that the check that every milestone has its news and the release never see them; a real milestone of the same version keeps its own news.
- The big tree comes in three sizes (`BIG_TREE_SIZES` in `src/lib/dev-menu.ts`); the largest has 1,000 windows and 20,000 tabs (21,001 entries, below the import's `MAX_BACKUP_NODES` of 200,000). Filled and stored within seconds, without freezing the tree; its whole state is about 5.7 MB as events and about 0.3 MB packed, so it goes into one pack and one snapshot, below the size of a pack (1 MiB) and of a file on the Tab-Bat server (4 MiB). No limit was raised.

## Rejected alternatives

- A key sequence in the tree: the tree's keys act on entries, and a sequence that shows nothing until its last key is easy to start by mistake; the settings page is where a tester looks for the version anyway.
- A setting in "Advanced": every user would see tools for testing, among real settings.
- Only in test builds: the store build is the one users report about; reproducing there needs the same tools.
- A test list that does not sync: a list kept out of the sync would be a new kind of list, with its own paths through undo, import and deletion; the test list is a normal one and the menu says that it syncs.
