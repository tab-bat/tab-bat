# 0009. Sync engine

How lists travel between devices: the event log, packs and read cursors, the merge, the bounds a round keeps, and how shared state is changed.

## Context

Several devices change the same list, often offline, through storage locations that only store files. Overwriting a shared file loses changes. Storage locations are unreliable: half-written files, login pages answered with status 200, out-of-order delivery by cloud sync programs, formats from newer versions, a service worker that dies mid-round. Events come from other devices and from places someone else may be able to write to. And a round awaits the network, while the user and other steps keep changing the same state.

## Decisions

### Event log and merge

- A change is an event. Each device appends packs of events only to its own log (`lists/<list>/events/<device>/<n>`) and reads the others'. Nothing of another device is overwritten.
- Times are hybrid logical clocks (wall time, counter, device), comparable as text. Each field of a node is last-writer-wins; a node's place (parent and the sibling it follows) is too. Deleting leaves a tombstone; a later change brings the node back. Cycles and missing parents land on the top level, the same on every device.
- Only shared fields travel (`SHARED_FIELDS`): names, titles, addresses, notes, favourites, colours, archive marks, the reading mark of a window worked tab by tab (2026-12-12, #297: concurrent marks on two tabs both stay, the first in the window's order counts; a device on 1.4.0 that moves or pins a marked tab leaves the mark on it, and receivers do not settle what arrives, so such a tab can carry a mark into another window, where the first one counts as well). 2026-12-16 (#363): "Open with the window" (`startTab`) is shared too, and (#356) the place of a tab in the queue of its window (`queueOrder`, [0004](0004-closing-archive-undo.md)): checked with the sources of 1.5.0 beside this version, which pass it on unchanged when they write, move or snapshot the tab. A device on an older version keeps a field it does not know in the shared state and passes it on; `known` there lacks it. After its update the round first fills each field missing in `known` as not set (null, `completeKnown`), as its tree has it: the field then counts as unchanged here, is not sent as cleared, and is taken in from the state. Known limit: the older version does not act on the mark, so a marked tab closed in the browser there goes as any other tab, on every device; undo there or a backup brings it back. Open state, window positions, collapsed state, the active tab, sound and split view are device-only. A new node field must be classified: shared (and backed up), backed up only, or device-only.
- A round first puts the changes made here into the state, as events stamped when the round takes them, then applies the shared state; the newest time wins field by field. A record that knows nothing yet keeps the old order. So when the same field is changed on two devices between two rounds, the change taken into a round last wins.
- An entry deleted elsewhere and not changed here goes here too; if it is open, it is closed in the browser, and the delete is not sent back. What is below it and not deleted elsewhere itself (new here, moved in, changed here, or still present elsewhere) is lifted out first: what is open here moves up next to the deleted entry in its window, or, when the deleted entry is the open window itself, is closed and kept, saved, in a window "Found again"; the rest goes to its place in the shared tree, else into "Found again".
- Nodes of unknown types from newer versions are kept and passed on, not shown and never sent as deleted.
- The merge is pure and tested with randomized runs of several simulated devices: all end with the same tree, and nothing is lost.

### Packs and numbers

- Pack numbers are given out once. The record is saved before sending (the pack waits in it) and again after; appending never overwrites an existing pack, also not on the server.
- A number already there with other content is refused: the server answers 409 `{error: 'taken', seq, last}` and stores nothing of that request; a folder or WebDAV reports `PackTaken` for a whole pack file with other content. The same content again is a pack sent twice and harmless; a file cut off is written again.
- On "taken" the device moves past the last number there, reads that place again from the start (its own numbers up to there like another device's, `ownBefore`) and sends its whole state again under new numbers. Packs are not renumbered: the number is sealed into them ([0007](0007-storage-and-keys.md)). `ownBefore` is cleared only once every place read has read this device's numbers up to it. After a crash of the computer the record may have gone back to before packs that went out (2026-12-16, #371):
  - Own numbers missing in one place but read in another are passed over there, as nothing else will bring them. Not when a snapshot there covers them: they were tidied away then, and may have held something else; the snapshot is taken in. Snapshots that cannot be read now (also one cut off) are not taken for none: they are waited for, up to two days (`WAIT_AT_MOST_MS`). Then the numbers are passed over. Given up with that: packs tidied away in that place that held something else than in the other one, if no readable snapshot there covers them.
  - What own packs bring back may be in one place only: the whole state goes out once more to every place (`wholeDue`), with a snapshot in the same round.
  - A pack still kept whose number was used before (up to `ownBefore`) counts as "taken", also when the number looks free: it may have been tidied away.
  - A place that can be read but not written (full, read-only) has one whole state waiting (`wholeAt`), not another one per round.
- A pack is dropped from the record only when every configured storage location has it; a location that missed packs gets the full state.

### Reading: no pack is passed over

- Every device's packs are read from number 1 on, also for a device this reader has never read. The read cursor moves only over packs read whole and without a gap.
- A gap, a pack that does not open, or a pack with events left out waits: it is tried again every round until it is read or a snapshot covers it, and the status says "cannot be read yet". When a snapshot fills a gap, the packs held behind it are taken in the same round, and the server position never runs past a pack that still waits.
- Of a pack, the events that fit the checks are taken in; the pack counts as read only when none was left out. A snapshot with events left out fills no gap and is no start for a new device; what fits of it is taken in.
- Packs that wait longer than two days (`WAIT_AT_MOST_MS`, twice the snapshot interval) no longer hold back the ones after them: those are taken in each round, but the cursor stays at the hole and no snapshot claims it. A removed device's packs are handled this way at once ([0010](0010-devices-snapshots.md)).
- This device's own packs count as known only if this record wrote them. A record made anew while its device already wrote to the list sets `ownBefore`: numbers from before it are read like another device's.
- Anything that jumps over numbers (a place emptied, a new key, tidying up) writes a covering snapshot in the same round.

### Errors and storage locations

- Errors are handled per storage location: a failing location drops out of the round, the others go on, and the error is shown at that location. Requests time out after 30 seconds (`REQUEST_TIMEOUT_MS`). Any new transport must refuse to overwrite a pack, have a timeout and report errors per location.
- Device notes and waiting packs are kept per storage location; a round replaces only what it actually read. State is saved around every network step, not only at the end of a round.

### Bounds of a round

- A stamp more than one day ahead of the local clock neither moves the clock nor enters the state. Such events are held, at most `MAX_HELD_AHEAD` (1000) per list, until their time comes, and travel on in snapshots.
- Names from outside are looked up only among an object's own properties; names every object inherits are never fields or kinds.
- One list's failure in a round stops only that list; it is reported in the status and tried again in the next round.
- Sync never moves an entry between lists: an id the tree has in another list is left out, with what is below it, and nothing of it is sent.
- For the sync, a list's status is the tree's: a list wanted active but still parked counts as not loaded and is neither read nor written. Amended 2026-12-11 (#317): except a private list whose key is here, whose events are read into its record for a removal from older backups ([0011](0011-private-lists.md)).
- Further checks on what comes in: [0006](0006-data-from-outside.md).

### Shared state changes by edits

- State that several steps change has no setter. It changes only through an edit function that gets the value as it is when the edit runs: `editLists` and `editStatus` (`ListSettings` in the lists controller), `edit(listId, change)` of the record store, `editValue(item, change)` for a stored value. This covers the lists, their status, a list's sync record, the join requests, the removed devices, the settings' times (`settingsTimes`), the marks of key changes (`listsRekeyed`), the deletion questions, the folded lists as the background changes them, and the switch of the retired browser sync. Lint refuses `.setValue` on them (`SHARED_SET_VALUE`), in the background and on pages.
- A change function is pure and quick: it may run on two copies (memory and storage) and does not await. Edits of one value run one after the other; a change that gives the value back unchanged writes nothing.
- The lists controller applies an edit to the lists in memory at once, before any await, and the same change to what is stored. What follows a change (private windows closed, a smaller archive) is worked out from the lists right before and right after that edit.
- A page does not write shared state from its copy: the settings page asks the background to change a list's status (`lists-status`). The background changes it as it is there and gives new windows another list when theirs stops being active.
- A list's record is forgotten in one step for every copy (`forget`). A round stores its record only while it is still the one held for the list.
- A mark that says "still to do" is written before the change it stands for (a mark that says "done" after it): the mark of a key change comes before the new key is saved. A mark without its change only does the work once more. Such a mark is taken away only for the state the work started from: a round notes the key-change counts when it reads the marks (`rekeyedForRound`), and `rekeyDone` leaves the mark when the list's key changed since.
- An incoming setting is stored value first, time last, and only if its time is still later than the time here, read after every stamp that waits to be written. Setting back to the defaults writes all chosen settings in one step.
- A list's record is written only when it changed: the record store (`keptRecords`) leaves an edit unwritten when the record is the object last stored and unchanged since, told by the `Map`s of `state` and `known` and a count of changes made to them in place (`changedInPlace`), the pack objects, and the JSON text of the rest. Code that changes `state` or `known` in place must call `changedInPlace`; every unit test checks each edit left unwritten against the stored record (`src/test/setup.ts`). The order of the writes stays (sealed pack stored before it goes out, `sent` after).

### A window taken out of the archive here, deleted from it there

2026-12-17 (#373). Every device deletes from a full archive by itself, so it can delete a window that another device is just taking back. The deletion is one event per entry, the taking out one for the window alone: by time, the window stayed empty or went with its tabs. Taking it out wins now, and the window stays whole (`src/lib/lists/archive-return.ts`, called by `exchange`).

- Three changes win over the deletion, if the deleting device did not know them: another archive mark (`archivedAt`), cleared (moved back, dragged out, named, starred, set to one by one only, opened) or newer (opened and closed into the archive again); something kept in the window now and not then (`holdsKept`: a star or a note on a tab, a note), as the archive never deletes such a window; an entry moved out of the window, which stays with what is in it while the window goes.
- The device that made the change and then reads the deletion says that the entries are there again, before it takes the deletion into its tree.
- The device that deleted the window and then reads the change, before its deletion went out, sends no deletion for what stays. So a window also stays open where it was opened. What a third device deleted along with the window is not sent as deleted once more: that would be newer than the deletion the third device takes back.
- Both went out before either was read (two storage locations, two rounds at once): the record remembers the windows deleted from the archive (`ListRecord.pruned`) with their mark, the ids of what went with them and the times of those deletions, and takes them back when the change arrives. Until that round the window can be gone on the other device, and is closed there if it was open; it comes back saved.
- Remembered are the 10,000 newest deleted entries, and always all of one exchange, as an archive can have any size and be cleared at once. 10,000 take about 0.45 MB in a record whose state has 17 MB, and about 13 ms per exchange. An entry is dropped once it is there again or was deleted anew. That every other device has read the deletion cannot be told from the record, so nothing is dropped for that.
- A record that went back in a crash remembers again what its own packs say it deleted, and says of what it lets back in that it is there again, as it may still have to read its own deletion in another storage location.
- Another mark does not always mean that someone took the window out: the same window open on two devices and closed on both gets two marks, and if one of them deletes it from its archive, it comes back. The archive is then one over its size until the next window closes.
- Deletions made on purpose give way too, as a deletion does not say why it was made, and keeping wins. A window deleted from the archive by hand comes back like a pruned one. So does a tab deleted by hand in the same round in which its window is deleted from the archive. With both out, also what the device that took the window out deleted before it read the other deletion can come back: a tab in it, or the window itself, if the other deletion is the newer one. A window deleted by a device that had read that it was taken out stays deleted, and so does a tab deleted in an earlier round.
- "There again" is an ordinary event with the entry's type and a new time. The fields stay as the state has them, so a change made elsewhere before the deletion is kept. No new format.
- With a device on 1.5: if 1.5 took the window out, a newer device that deleted it brings it back whole; a group dragged out of it there can lose its tabs. If 1.5 deleted it, the window stays whole only if the newer device that took it out reads the deletion before its own change goes out; else it is lost as before.

### After a crash of the computer: stores of different age

2026-12-17 (#372). The tree, the lists' sync records and the settings are three stores (two databases and `storage.local`). After a crash of the computer each may be older than the others: Firefox, and Chrome with its SQLite storage, keep every database in a file of its own. What is missing in one store was then lost, not deleted.

- Each list has a number for the last agreement between the tree and its record. `exchange` raises it when it changed the record. The tree's database stores it in the same write as the tree (`marks`, `agreed:<list>`), and the record holds it too (`ListRecord.agreed`). The tree is saved first, so in normal life, also after a stop or a failed save at any point, the tree's number is never the smaller one. Ordinary saves carry no number. The save that carries one waits until it is on the disk (`durability: 'strict'`, a few milliseconds), as the record is written right after it into another database; so a crash rarely finds them apart. The numbers decide all the same.
- The tree's number of a list goes only after its record is gone (`deletionDone`), not when the list is deleted: the record stays until the deletion is out, and a list put back from a backup before that would look like one the crash took back, and get its entries twice.
- The records' database keeps each number in a store of its own too, written with the record: the start compares only numbers, and reads a whole record only when they differ. A record that cannot be read or used is left to the sync, and the start goes on.
- The tree's number is smaller: the tree went back. Its lists are brought to what the record agreed to (`bringBack`), at the start of a browser session before the windows are read (`crash-recovery.ts`), else in the next `exchange`. Nothing missing goes out as deleted. An entry the record did not agree to goes only if another device deleted it and it is not open. So what was deleted here in the lost stretch may come back, on every device. If the record could not be read at the start, its list is brought back only by the first round that can: an entry changed or deleted between the start and that round goes back to what the record has.
- The record's number is smaller: the record went back. What the tree and the state read from the storage locations have alike counts as agreed (`agreeWhereSame`), and is not stamped anew. An entry that arrived in the stretch the record lost and is deleted here before the next round comes back: the record never knew that it was here. The same holds after a stop of the background between the two saves.
- No number on either side (the update from 1.5) is no crash, and changes nothing.
- The tree's database keeps a copy of the lists (`marks`, `lists`), written before every change of the settings. A start puts both together (`lists-at-start.ts`): a list only one of them has stays, the newer description counts, and between two as new as each other the private one.
- A list missing here counts as deleted here only with a mark from its deletion (`deleted:<list>`), which stays until the deletion is out. A list in the settings with a mark and no entries here is not taken for deleted: the settings may be from before the deletion, but as well the database from before the list was put back from a backup. Its number goes with the mark, and its record fills it again. So only once its deletion is out is a list sure to stay deleted: before, a crash that takes back the settings or the tree's database brings it back whole. Missing from both, with a mark, but with a record that agreed again after the deletion (a higher number than the tree's), it was put back and then lost: it arrives again. If all three went back to between the two, nothing here says so, and its deletion goes out. Without the mark it was lost and arrives again. Before, it was deleted on every device.
- Entries of a list nothing describes are never put into another list ([0008](0008-lists.md)).
- What a crash can still take: changes that were in no sync record yet, so without a storage location everything in the lost stretch. Nothing can tell that they are missing.
- Entries that moved between lists: an entry left out because the tree has it in another list is remembered (`leftOut`), and taken in once it has left that one. Before, a list that had its turn before the old one stayed without the entry.

## Rejected alternatives

- A number raised with every save of the tree: it would write into both databases for every change, and the record would be behind after every ordinary stop, which is no crash.
- Trusting the order of the two writes, or only `durability: 'strict'`: the order in which writes are confirmed is not the order in which they reach the disk, and even a strict write is no guarantee on every disk.
- Asking after a crash which missing entries were deleted: the user cannot know, and keeping loses nothing.

- One shared file per list: lost updates.
- Move algorithms and fractional indexing from the literature, conflict copies for notes, or an edit time per field in the tree: more than the merge needs; field-level last-writer-wins is enough.
- Shared state first in a round: an unsent local change silently loses to an older one from elsewhere.
- Closing everything inside a window deleted elsewhere: loses what is new or changed here.
- Skipping what cannot be read, or accepting a gap after a while (moving the cursor past it): the missing pack is lost once it arrives, and snapshots pass the hole on.
- Taking packs after a gap in at once: the tree would show half-applied changes during the usual short waits of folder sync programs.
- Keeping events that fail the checks in the state to pass them on: they come from outside and failed the checks that keep the state safe.
- Every entry that is changed on one device and deleted on another brings back what was in it (#373): a deletion made on purpose would come back too often. Deciding by the time of the two changes: the order in which devices sync would decide whether a window is lost.
- Writing over a taken pack number, or renumbering waiting packs: loses the other pack's events, or the packs no longer open.
- Taking any stamp and trusting device clocks, or dropping events stamped too far ahead: one wrong clock holds back all devices, or a device a little ahead loses its changes.
- Reading again before each write instead of edits, or a lock around a whole round: has to be remembered at every new path, or the user's actions wait for the network.
- A counter or time stored inside each mark: changes a stored format other versions read, for a case that only exists while one background runs.
- Comparing or hashing the whole record to skip a write: as costly as writing it. Writing it once at the end of a list's turn: the store before sending is what makes a stop between sealing and sending lose nothing.
