# Pitfalls

Mistakes that already happened in Tab-Bat, each with the rule that keeps it from happening again. Read the sections that touch your change. Each section starts with the rule from [CONTRIBUTING.md](../CONTRIBUTING.md#rules-that-follow) its cases belong to. A new line names the test that holds it: `(test: path)`, at the end of the line; `npm run check:pitfalls` (and CI) fails for a new or changed line without one, and for a file that is not there. When a bug teaches something general, add it here.

## Data loss

Rules 2, 3 and 6.

- **Treating `windows.onRemoved` as final.** Chrome reports every window as removed when it quits; the tree emptied. Mark first, decide after a grace period, and let the next start match what is still pending. A slow system shutdown can outlast the grace period, so matching after a restart also looks at saved and archived windows.
- **Saved entries inside something open.** Saved sub-tabs under an open tab were lost when its window closed. Anything saved inside an open structure must survive the structure closing.
- **Explicit field lists in copy code.** An import copied a fixed list of fields and dropped one (archived windows became ordinary ones). Earlier, notes, favourites and other fields got lost in restores. Copy `{ ...source }` minus device-only fields; the checked field list (`FIELDS`) is held to the node types by the compiler, and the round-trip test asserts that its tree holds every field in it. Every new node field is decided explicitly: shared, backed up, or device-only.
- **Destroy, then import.** "Replace" cleared the tree before the file was checked; a cycle overflowed the stack after thousands of inserted nodes; a child listed several times multiplied 18 nodes into 131,070 tabs. Check and normalize first, then change all or nothing, without recursion.
- **Rotation by count.** Keeping the last 20 backups meant the last good state was gone within a day after a large deletion. Thin out by age, keep backups taken before deleting, and keep the largest while the newest is much smaller.
- **Counting a download before it is complete.** Old download backups were removed before the new file existed. Wait for the browser to report completion.
- **Swallowed write failures.** Changes taken before a save that then failed were gone; a catch-all only logged. Keep what was not saved and send it with the next write; save first, then tell the views; pop an undo step only after it succeeded.
- **Silent failures followed by cleanup.** A snapshot write failed silently and pruning ran right after it. Log failures, and never clean up after a failed write.
- **Keeping the copy that is kept nowhere.** Duplicate clean-up suggested keeping a tab open in a private window and deleting the saved one; it also compared across lists. When choosing which of several entries stays, prefer the one that is stored and stays, and compare only within one list.
- **Deleting after a backup that may have failed.** Clean-up sent "backup now" and the deletion as separate tasks; a failed backup was only logged. Delete in the same task, only once the backup is stored, and do the slow parts after a backup (downloads) outside the queue.
- **Automatic deletion that looks only at age.** Archive pruning took the oldest archived windows whatever they held, also those named, starred or given a note in the archive; imported archived windows beyond the size went with the next closed window. What deletes by itself skips what the user chose to keep, and deletes more than its usual turnover only after a backup.
- **Comparing with a state already replaced.** A smaller archive size from another device was compared after the lists had been replaced, looked like no change, and pruned without backup or undo. Work out what a change does against the state before it, where it is applied.
- **Repair that throws or deletes.** `repair()` threw during undo and left orphans; afterwards startup threw and sync never started. Repair never throws and never deletes; the tree heals itself on load.

## Sync

Rules 1, 2 and 3.

- **Saving state only at the end of a round.** A crash between writing pack N and saving the record gave the next change the number N again; stores that overwrite or ignore duplicates hid the loss. Save around every network step, and never overwrite a pack.
- **A cursor at "highest seen" with skip on error.** Half-written files, login pages answered with 200, newer formats and out-of-order cloud sync lost packs for good. Move the cursor only over packs read without a gap; retry the rest.
- **Exceptions to "read without a gap".** A reader new to a device took its first pack at any number, a record made anew took all its own packs as known, and server packs held behind a filled gap were never read again; snapshots then claimed the holes. No exceptions: read every device from 1, read own packs from before the record, take held packs once a gap is filled, and claim in a snapshot only what was read.
- **Fixing one wait creates another.** After that fix, packs that jump over numbers made readers wait up to a day for a snapshot, and removed devices were waited for forever. Whoever creates a jump writes a covering snapshot in the same round; removed devices are not waited for. But not waited for is not read: a removed device's gap was read past without trying a snapshot, its cursor claimed the hole, and removing it deleted snapshots that were the only cover. Take what follows in, keep the cursor at the hole, keep the snapshots.
- **"Arrived everywhere" computed over one round.** Fast rounds include only the server; packs were dropped before the other storage locations had them. Compare against all configured locations, never against "this round".
- **State built from what this round read.** Device lists and waiting packs flickered because fast rounds read only the server. Keep state per storage location and replace only what was read.
- **A list's record stored before its tree.** The record (`known`: what the tree has) went into its database before the tree was written into the other one; a stop or a failed tree save in between made the next round send what another device had added as deleted here. Store such a marker only once the tree is saved (`inQueueSaved`).
- **Reading state before an `await`, acting after it.** A list was parked during a running round; the round then saw a tree without the list and sent deletes for all its entries to every device. Check status again inside the queue step, after every await. Later a round wrote back the lists it had read before its awaits, undoing a rename or deletion made meanwhile: apply a result as an edit of the state as it is then. Such state has no setter, only edit functions ([0051](decisions/0051-shared-state-changes-by-edits.md)).
- **The wanted status taken for the tree's.** A list switched on whose loading failed stayed parked while its status said "active"; a round would have taken its empty place in the tree for every entry deleted. What the sync and the tree's users see is the status as the tree has it: active only once the list is loaded.
- **Deleting a subtree on a remote delete.** A parent deleted elsewhere took new and moved-in children along; randomized tests checked only that devices agree, not that nothing was lost. Lift children out first; property tests assert that nothing is lost. Later the same happened inside windows open here, which the lifting skipped, and the randomized tests never had anything open: give them open windows and tabs.
- **Taking in what came from elsewhere before what changed here.** A field changed here and not sent yet was overwritten by an older change of the same field from elsewhere, and nothing was sent. Take the changes made here as events first; then times decide.
- **Restamping events in snapshots.** Snapshots that gave events new times could bring deleted entries back. Keep the original times, also when uploading again and on a new key.
- **Ping-pong between devices.** Mirrored changes came back as new ones; two devices kept redirecting each other's tabs. Events carry their origin; following a tab is rate-limited.
- **Reusing a storage key with a new meaning.** The check for a copied profile read a key that held another time in older versions; every device took a new id after the update. A new meaning gets a new key; store the time before writing; test with the old value.
- **Classifying files after the layout changed.** The check for "only this device's files" did not know new folders, so every location counted as foreign. When the storage layout changes, update and test every function that classifies files.
- **A failing location aborts the round.** One location rejecting a device note stopped the round for all. Catch errors per location.
- **Descriptions written only when they differ.** A storage location that was away (or added later) never got a list's description. Every location converges to the newest state, not only to changes.
- **Mutating a value returned from storage.** Changing it in place altered the shared fallback object. Copy before changing.
- **A read that failed taken for "not there".** `.catch(() => undefined)` on reads from storage locations made a description not read look missing (and written over, a deletion mark with it), a device's last pack number 0 (the next packs took numbers used before), a device note or a join request not read look gone (forgotten), and a key check not read look absent (written over). A failed read gives `UNKNOWN` (`unknownOnError`); unknown keeps things as they are, and nothing is written over what was not read. Lint asks every silent catch why (`tab-bat/no-silent-catch`). (test: `src/lib/background/list-sync-decisions.test.ts`, "a place that cannot be read is unknown, not empty")
- **Concluding from absence.** "Active on no device" was shown as fact, though devices report only in the locations they use; deleting on that basis could take a list from someone. Use data that travels everywhere, phrase it as "seen from here", and keep when in doubt.
- **A stamp from a clock that is ahead, capped only when read.** A setting from a device a day ahead counted as "now" in every round and undid each later change elsewhere; "keep (for all devices)" stamped with this device's now stayed older than a deletion from the future. Write a capped stamp back, and make a decision newer than what it answers, not just "now".
- **A time stamp from far ahead taken as it is.** Every event read moved the list's clock to its time; one stamp from the far future made every later change here lose against it, or pushed the clock past what a stamp can hold, so no other device accepted anything from here again. Bound what moves the clock against this device's own time, and hold an event from too far ahead until its time comes.
- **One list's error ends the round.** Something in one list's state that threw stopped the round for every list after it, the device notes and the joins, in every round. Catch per list, say which, and take its record again as saved.
- **Waiting for devices that never deliver.** Tidying up waited for a snapshot from every device with a note, also those that do not read the list (not loaded, no key): events grew for good. Wait only for those that can deliver.
- **Two writers of one setting.** The settings page wrote the whole lists array from its own copy; a list that had just arrived was missing from it and would read as deleted here. One writer (the background, by message) for shared state.
- **A record forgotten in the database, kept in memory.** Leaving a list forgot its record only in the database; the round's copy in memory came back with the list and sent every entry as deleted. Forget through one function that clears every copy.
- **Forgetting a list whose deletion failed.** A deletion from elsewhere that failed here (the backup before it) was swallowed; the round still dropped the list and its record, and its entries went into another list, a private list's into a normal one. Drop a list's record and description only after the local deletion succeeded; otherwise keep it as it is and try again. The same for a deletion here: keep the record until the mark is in every storage location.

## Private data

Rule 5.

- **Sealed data restored into a public list.** A restore without a target let a private list's entries fall back to the default list. Sealed content goes only into its own private list; private data never falls back to a default.
- **Duplicate detection across lists.** Import and restore took a private list's window for "already there" when a normal list had one with the same tabs, and wrote its name, notes and star into the normal one. Comparing, merging and taking over happen only within the target list, and never into or out of a private list.
- **Private windows into normal lists.** Several paths changed a list id without checking privacy (taking open windows, moving a mixed selection, deleting or unloading a list, a new window in a list). Only the confirmed move crosses between private and normal.
- **Ids from a list's events looked up in the whole tree.** Taking a shared list into the tree found an id of another list and moved that entry, with what is below it, into the shared list. Sync looks up and changes only the nodes of the list the events belong to; an id the tree has in another list is left out.
- **A denylist for the diagnostic log.** It carried titles, addresses, notes and private nodes; an unsalted address hash is still private data. Allow fields one by one; replace private identifiers.
- **A fallback that writes unsealed data.** The export fell back to the view's own nodes when the background did not answer. On privacy-critical paths, fail visibly instead of falling back.
- **Undo after a list left.** Undo restored private entries into another list. Forget undo steps when a list leaves the device.
- **Repair that re-homes into the default list.** Undo after a private window closed put its nested tabs into a "found again" window without a list, which fell into the main list and so into the database, backups and sync; strays of a sealed list in an imported file did the same. A step remembers each node's list; a repair puts a stray only into its own list, never into another.
- **Tab-Bat's own pages for a tab of a private window.** Chrome cannot show an extension's pages in a private window and opens them in a normal one instead; the placeholder page of a private tab, with its address and title, landed there, and the tree followed it into a normal list. A private window never gets one of Tab-Bat's pages; a tab the browser opens in another window than asked for is closed, and its entry stays saved.
- **Private ids in the log from a new event.** A newly handled browser event logged private tab ids. Every log entry goes through `scrubPrivate`.
- **Private ids logged while the entry is not in the tree.** `scrubPrivate` asks the tree, so an id of an entry not there at that moment went into the log as it was: undo named the private tabs it was about to bring back, and a view's message the id it chose for a private tab group not made yet. Undo tells private entries by the lists its step remembers; an id a view makes up is not logged. (test: `src/lib/background/private-sink-table.test.ts`, rows "undo", "redo", "group-tabs")
- **"Keep its tabs?" for a window that is kept anyway.** It was offered for every closing private window, also one of a private list that opens privately, and keeping copied that list's entries into a normal list; taking in an open window took any window the view named. Only windows of the private windows are offered or taken in. (test: `src/lib/background/private-sink-table.test.ts`, "keep its tabs?" is asked only for the private windows)
- **A list private now, in the clear in an older file.** Entries of a list that was public when the file was made fell back to the default list when the list was not loaded here. A list private here takes its entries in the clear like sealed ones: into itself, or nowhere. (test: `src/lib/lists/import-lists.test.ts`)
- **"Private" known only in memory.** An event that woke the background (a private window closing) came before the set of private windows was filled, so it was logged with its ids and its "keep its tabs?" question was skipped. What decides privacy must survive the background sleeping (`storage.session`) and be loaded before it is asked.
- **Deleting a private list left its open tabs in the database.** Everything under a node that became private is removed from what is stored.
- **Local files in a release package.** The sources package for addons.mozilla.org contained a local database, tickets and notes, because WXT ignores `.gitignore`. The packaging step checks the sources zip against `git ls-files` and forbidden patterns.

## Security

Rule 4.

- **A comparison code computed from files read again.** Someone who can write to the storage location could sit in the middle; six digits without commitment can be brute-forced. Compute only with values remembered yourself, commit to the key first, and include the context.
- **A comparison code confirmed on one side only.** The device handing out a key waited for the user, the device receiving it did not: it kept whatever key answered. Both sides confirm the code before either uses what it received.
- **Plain text accepted despite a key.** A file without encryption was read as plain text. With a key set, reject it; bind ciphertexts to their context.
- **Deleting with only the storage key.** A deletion mark or an unreadable description deleted a private list everywhere. Proof of the list key is needed to delete; unsure means keep.
- **Making public with only the storage key.** A newer public description, from anyone with the storage key or from a device that still had the list as public, turned a private list public everywhere and sent its content out again sealed only with the storage key. Turning private into public needs proof of the list key, like deleting; a device that cannot open a private description never writes over it.
- **A server that accepts any number.** A huge pack number made a list unreadable for everyone; `data: null` returned 200 and stored nothing. Validate strictly on both sides.
- **Unhandled parse and socket errors.** A malformed request or frame killed the server process. Catch around parsing and on every socket, with process-level handlers as a safety net.
- **Ids from outside taken as they are.** A list id from a file or a storage location was any string, though ids are path segments and some are reserved (the private windows). Check every incoming id with `isListId` at the boundary; an import gives a list whose id fails a new one, a description with such an id is ignored, and the sync and the paths refuse it once more.
- **Names from outside looked up on plain objects.** A field or kind named like something every object inherits (`constructor`, `hasOwnProperty`) found the inherited value instead of nothing, and the check threw. Look up names from outside only among own properties (`Object.hasOwn`, or a `Map`), and never take such a name as a field.
- **Only one format version recognized.** A sniffer knew only version 1, so a locked private list showed as damaged. Update every format check when a version is added.

## Browsers

Rule 2, and the browser item of the checklist (9).

- **Reconciling before the waking event is handled.** When an event woke the service worker, the start-up reconcile treated a navigation as another page and a close as "save". Within a session, trust tab ids and let the pending event decide.
- **Reading the tree in an event that wakes the background.** The address-bar search read the tree before the start had loaded it: it threw, and Enter did nothing; before the lists are loaded, a private list is not yet known as private. Every handler of a browser event goes through the queue (the start runs first in it) or waits for the start.
- **Setting a "done" marker before the work is saved.** "Session seen" was set before the reconcile was saved; a failed start left stale ids that clashed with the small ids Chrome reuses. Set markers last. Later the window being opened was forgotten in the task after its save, though the save had failed: a stop then took the window in again with every tab twice. Last means after the save succeeded (`whenSaved`).
- **Tidying up on every start of the service worker.** The worker starts many times within a session; a sweep of unused access at each start could take back access the settings page had just been granted, before it saved the address. Tidy up what others may be in the middle of only when a browser session starts.
- **The service worker stops in the middle of a multi-step operation.** A half-opened window came back as a new one with all tabs twice. Record such operations in `storage.session` and resume them on waking.
- **Opening a tab outside its group.** A single saved tab opened outside its tab group, and the tree followed the browser. An opening plan carries its window and group.
- **Chrome refuses `tabs.move` during a mouse drag.** Wait for the release.
- **Several tabs moved at once scramble the tab strip.** Chrome moves them one after another; move them one by one in the right order.
- **Chrome does not always report that a window closes with its last tab.** Decide by "was it the last open tab".
- **Shift held over a child element prevents dragging in Chrome.** While Shift is held, the row body ignores the pointer, its buttons stay usable.
- **Firefox reports the tree window first as an empty tab**, and `tabs.group` without a window id groups in the current window. Forget the tab once identified; always pass the window id.
- **Firefox rejects `chrome://newtab`.** Map new-tab pages to each browser's own.
- **Setting a window's size and position separately** with mixed screen scaling stretched windows across screens. Set state and bounds in one call.
- **Global shortcuts swallowing keys.** Tree shortcuts caught Enter on buttons and Tab never left the tree. Ignore shortcuts while a button, select, link or menu has focus.
- **A startup race in the view.** The active tab was reported before the view had its node, which showed "no active tab known". Requests to show something remember the target and apply it after the next update; only explicit requests report "not found".

## Tests and code

Rule 7, and the tests item of the checklist (10).

- **Tests that stay green under deliberate bugs.** 15 of 34 hand-made mutations survived, among them data loss and private data in the network. Test decisions and failure paths, not only the happy path; a regression test must fail without its fix.
- **Testing a path the real handler does not take.** A test passed while the tracker took a shortcut that returned early. Test the real flow.
- **The same list in two places.** A message type list existed twice; one copy lacked a type and a confirmed action did nothing. Define such lists once.
- **Dead code and stale comments.** Unused files, handlers without senders and comments that contradicted behaviour piled up; documentation relied on dead code. `knip` reports nothing; correct comments when behaviour changes.
- **Headless blind spots.** `system.display` crashes headless Chrome (stub it, also after every worker wake); `runtime.onStartup` does not reach builds loaded with `--load-extension`; closing the worker's target restarts the extension (use `ServiceWorker.stopWorker`); permission dialogs hang. Name in the pull request what was not checked in a real browser.
- **Measuring with small data.** Clearing a search took 0.3 s in the test browser and 2 s with 6000 real tabs. Measure with real sizes (about 450 windows and 6000 tabs); hide rows instead of rendering again.
- **Checking what an API really returns.** The favicon store answers unknown pages with a generic globe, not an error.
- **Scoped styles.** Svelte component styles do not reach child components.
