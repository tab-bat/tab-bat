# 0005. Backups and import

Automatic backups, the backup file format, import and restore, and which node fields a backup carries.

## Context

Undo lives only for a while; a bug, a mistake noticed days later, a broken sync or an update that damages data need an older state. Backups, exports, imports from Tabs Outliner and bookmark files, and trees from other devices all come from outside the running tree and can be old, newer, damaged or hostile.

## Decisions

### Automatic backups

- Backups of all lists (private lists sealed with their own key) in IndexedDB: at every browser start, at a chosen interval, and always before anything destructive (delete all, replace on import, delete or leave a list, shrink an archive, clean up).
- Rotation is thinning, not a count: the newest N, one per day for 14 days and one per week for 8 weeks; backups taken before deleting are kept for a month; the largest is kept while the newest is less than half its size.
- Optionally also into the download folder (optional `downloads` permission); a download counts only when the browser reports it complete, and only then are old ones removed.
- Each storage location also gets a backup per device per day (an envelope: packed, and sealed with the storage key if the location has one, bound to its context, see [0007](0007-storage-and-keys.md)).
- Backups in the browser's database are lost when the extension is removed; the settings say what protects against what (mistake, new browser, lost device).

### A backup before every update

- **Before the update, in the old code.** The background listens to `runtime.onUpdateAvailable` (Chrome and Firefox), registered in the worker's first run, so the browser waits with the update until the extension reloads. Tab-Bat then makes a pinned backup through the queue (after whatever came before it, through the same private filter and sealing as every backup), named with the coming version (`beforeUpdate` in its record, "before the update to 0.49.0" in the list), and calls `runtime.reload()`.
- **Never held up for good.** A backup that fails, or takes longer than 30 seconds (`UPDATE_BACKUP_MS`), still leads to the reload; the diagnostic log says which (`update-backup`, `update-backup-error`, `update-backup-timeout`) and is written before the reload. Asked twice, it backs up and reloads once. A version from the browser that is not one to four numbers joined by dots is named as unknown ("before an update").
- **In the new code, before a schema upgrade.** When the database is upgraded from an older version (`oldVersion > 0`), the upgrade first copies the stored tree and the parked lists as they are into the `beforeUpgrade` store, in the same transaction, before any migration step. A migration that throws aborts the whole upgrade and leaves the old data as it was; the copy is for a migration that succeeds and damages data all the same. The next start (once the lists and their keys are loaded) turns each copy into a pinned backup named like the one before an update and removes the copy in the same write. A copy whose backup fails stays and is tried again at the next start. A private list whose key is not here is left out of that backup, as out of every backup.
- The local build (`npm run install:chrome`, `install:firefox-dev`) goes the same way: the watcher in the old build reads the coming version from `local-build.json` and calls the same function before it reloads.
- Chrome installs an update while the background is not running without sending the event; then only the upgrade's copy (if the database is upgraded) and the start backup cover it.

### Import and restore

- Import and restore add saved windows; nothing is overwritten. Windows that exist already (same addresses and notes) in the list they go into are not added twice; they only get what they lack (notes, stars, position). A twin in another list never counts, so nothing of a private list fills in a normal one. Private windows never count as existing.
- "Replace" is a separate, red, confirmed path that clears only after the file was read, opened and checked, and takes a backup first.
- Every file is made sound before use (`normalizeNodes`): one root, unique ids, no cycles, tabs only in windows, checked fields, a node limit, deeper entries lifted ([0006](0006-data-from-outside.md)); orphans go to "Recovered". Import runs without recursion and rolls back on error.
- Sealed private lists go only into their own private list, never into another one, and are opened by the import's own step.
- Choosing windows (2026-12-08, #247): a file with lists shows its windows under the list they come from (`groupWindows` in `src/lib/import/window-groups.ts`), each list with a checkbox for its windows shown; files without lists stay one flat list, where a group would only repeat the file. A sealed private list shows as "Private list", without its name or anything else from inside, until a key opens it; a key that opens nothing leaves it sealed in the file (`openedForChoosing`), so that another key can be tried and a wrong one never drops it from the import.
- Restoring any automatic backup, including the one before an update: ⋯ → "Automatic backups …" → "Add".

### OneTab and Session Buddy (2026-12-04, #209)

- OneTab's list (`address | title` per line, an empty line between groups) is read as a file and when pasted into the tree: a saved window per group, titles kept. As a file, a plain list of addresses reads the same way; pasted, such a list stays an ordinary paste (a title on at least one line is what tells OneTab's list apart). A text is OneTab's list when more than half of its lines that are not empty are addresses and one is a page: one odd line (a heading, an address with a space) is skipped and counted, in the dialog and in the paste's notice, instead of refusing the whole list. A text without titles whose first line is no address but holds a comma (a CSV header such as `url,title`) and that has an address followed by a comma is a CSV file, not such a list, and is refused (2026-12-07, #230): read as a list, the rest of each line would be glued to the address. Pure parser in `src/lib/import/onetab.ts`.
- OneTab's HTML export (2026-12-06, #209) is read too, tag by tag without a DOM (`src/lib/import/onetab-html.ts`), into the same groups and under the same rules as the text (`OneTabGroups`). A group whose title is only its tab count (no count beside it) stays unnamed. A group copied from OneTab starts with up to two lines without an address: the first is the window's name, the second a note at the top of the window, since windows have no note of their own; only those head lines are not counted against the "more than half are addresses" test. It is checked before the bookmark file, and is told apart by OneTab's own ids and classes and the absence of the bookmark file's doctype.
- Tab-Bat's own tree page saved by OneTab or Session Buddy stays out and is counted (`isTabBatTreePage`): the converters stay pure, the view passes the address of this extension's tree page in (`importOptions`); another Tab-Bat's tree page is told by its address (`tree.html` of an extension) and its title starting with "Tab-Bat". Other pages of Tab-Bat (the settings) come in like any page.
- Session Buddy: only its JSON export (`collections` → `folders` → `links`, and the older `sessions` → `windows` → `tabs`), in `src/lib/import/session-buddy.ts`. Its text and CSV exports are not read: the JSON holds the same and more, and the text forms cannot be told apart from other text for sure. Collections without a title come first, before any section, since a section holds everything up to the next one. Folders that were private windows (`incognito`), and links marked so, stay out and are counted as skipped, like addresses that run code (`bookmarkableUrl`, as for bookmark files).

### The daily backup of a storage location

- ⋯ → "Import …" recognizes a storage location's file by its format and hands it to the background, which opens it (`openBackupEnvelope`): with the key typed in, else with the storage key on this device; a file written without a key opens without one.
- When no key here fits, the view asks for the key and tries again, until it fits or the user gives up. A typed key is used for that file only; it is not kept and does not become the storage key of this device.
- What comes out is a backup like any other and goes the import's usual way: checked (`parseBackup`), its windows offered for choosing, added or replacing with the backup before it.
- The user finds the file (`backups/<device id>/<time>.json` in the folder of a local or WebDAV storage location); FEATURES and the help say where. A Tab-Bat server keeps these backups in its database, not as files to pick; they are reached through the list below.
- Too large for its place (2026-12-08, #84): split as a snapshot is ([0010](0010-devices-snapshots.md)), only when the place does not take it whole. The parts lie beside it (`<time>.part1-<digest>.json`, `.part2-<digest>.json` …, the start of each part's SHA-256 in its name), so that the backup and its parts can be picked together from one folder (the import's file picker takes several files), and a backup written again under its name (a list made private taken out of it, #91) gets new parts while the old ones stay until it is complete; the file of its name becomes an envelope of version 3 that lists their SHA-256 digests. An older version says "newer Tab-Bat" for it and lists and rotates only names that end in `Z.json`. The parts are written first, the list last. Rotation counts only backups, and removes the parts of a backup that goes, the parts the backup just written no longer names, and parts that belong to no backup kept (left by a stop). Picked alone, or without every part (found by digest, whatever their names), it is not opened: the message says to pick it with its parts, or to use the list below, which reads the parts beside it.

### Choosing one in Tab-Bat (2026-12-02, #127)

- ⋯ → "Backup from a storage location …" lists the daily backups of every storage location this device syncs with (the ones switched on, and the Tab-Bat server when it is on), per storage location, device and day, with "Add" as in the automatic backups. The same for every kind: each is read as a `SyncStore` (`backups/` and its device folders listed, one file fetched), so the Tab-Bat server needs nothing new; its file routes already list and fetch them.
- The background reads the storage locations; the view sees only names and times. Device names come from the device notes this device read; a device it does not know is shown by the start of its id. Only folders named like a device id and files named like a backup's time count, at most `MAX_BACKUP_DEVICES` devices and the newest `MAX_BACKUPS_LISTED` of each. A storage location, or a device's folder, that cannot be read says so and leaves the others (unknown, not "none").
- "Add" has the background fetch that one file and open it with `openBackupEnvelope`, as a picked file; the key is asked for the same way and used for that backup only. The opened backup goes the import's way, every window into its list (`target: 'keep'`), without a choice of windows: like restoring an automatic backup, it only adds. Nothing of the backups is stored or cached on the way.
- 2026-12-30 (#429): a backup that is not encrypted although its storage location is (this device uses encryption, or a key check lies there) is added only after a question (`openBackupToAdd`). Who can write to a storage location but has no key can replace a backup by a plain one of their own; one written before the location got its key looks the same, so it is not refused. Neither the key check alone decides (it can be taken away there) nor a key kept on this device (it stays when encryption is switched off). A picked file is not asked about: the user chose it, and where it lay is not known. The clean-up of older backups ([0011](0011-private-lists.md)) writes such a file back without the list and still not encrypted, so that it never becomes one that looks real. Rejected: refusing plain backups newer than the key; a file's time is whatever its writer put there.
- A storage location set up but switched off is not read: it was switched off on purpose; its files can still be picked in the import.

### Format and fields

- The format has a version (`BACKUP_VERSION`, now 2). Only that version is read: a newer one is reported, not guessed; an older one is refused (the format floor is in [0007](0007-storage-and-keys.md)). New node types or file sections raise the version; new fields do not.
- Every node field is in exactly one group: structural (`id`, `type`, `parentId`, `children`), common to all kinds (`COMMON`: `collapsed`, `listId`), device-only (`DEVICE_FIELDS` in `src/lib/tree/types.ts`), naming another node by id (`ID_FIELDS`), or backed up (`FIELDS` in `src/lib/tree/field-checks.ts`, with a type check per field). Making a file sound keeps only these and drops the rest.
- The compiler holds `FIELDS` and `COMMON` to the node types (`satisfies`): a new field in none of the groups is a type error until it gets a check or is declared device-only; a check for a field the type does not have is an error too.
- Import copies `{ ...source }` of the sound node minus device-only, id and placing fields, so the copy itself has no list to forget. Unknown node kinds become tabs (with an address) or notes.
- `DEVICE_FIELDS` is the one list of this browser's fields: import leaves them out, and a test makes sure none of them is backed up or shared (`SHARED_FIELDS`).
- A round-trip test over all fields guards the format, and asserts that its tree holds every field in `FIELDS`. An older Tab-Bat drops a field it does not know when it reads a newer file of the same version.

## Rejected alternatives

- Keeping the last N backups: after a large deletion the last good state disappeared within a day.
- A backup only at the start of the new version: it is made after the upgrade, by the code that may have damaged the data.
- A backup built inside the upgrade transaction: private lists must be sealed with keys read outside the database, and an IndexedDB upgrade cannot wait for anything else.
- Waiting for the update backup without a limit: an update that never comes is worse than one without its own backup.
- Copying all fields of a file unchecked: a file from outside could put any field of any type into the tree. A field list checked only by tests: it depends on the test tree being extended, the step that gets forgotten.
- A part "In the storage location" in the list of automatic backups instead of the import: needs every kind of storage location read from the tree window; the import also works when the device no longer has the location set up. Added on top since (#127), as a list of its own, read by the background.
- A new server endpoint for the backups (#127): the server's file routes already list and fetch them, and a new route would leave older servers out.
- Choosing windows from a storage location's backup in the list (#127): "Add" restores like the automatic backups; choosing stays with the import of a picked file.
- No longer writing the daily backup to storage locations: the lists there follow every deletion that syncs; the daily backup is the copy that does not.
