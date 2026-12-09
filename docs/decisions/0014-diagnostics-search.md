# 0014. Diagnostic log and search

The two features that read what the user has open: the diagnostic log for bug reports, and the search in the tree and the address bar.

## Context

Bug reports need to know what happened in which order, without exposing what the user browses. With thousands of tabs, finding something is a main use; people search in their own words, with typos. Both read content, so both are places where private data could leak ([0002](0002-private-data.md)).

## Decisions

### The diagnostic log: identifiers only

- A ring buffer of recent events (browser events, view actions, sync rounds, matching at startup) that the user can save and attach to a bug report.
- It contains identifiers, positions, counts and flags only: no titles, addresses, notes or names. Fields are allowed one by one (an allowlist), also for new message types; arrays appear as counts; address hashes are not used. Every new log entry goes through the same filter, and a test checks that no titles or addresses leak.
- That two tabs show the same page is said by a number per file (`page`, counted in the order of the tree), never by anything derived from the address.
- Private windows: their entries are skipped, identifiers of private nodes, windows, tabs and tab groups are replaced by "(private)" (`scrubPrivate`), and the tree part of the saved file leaves out the nodes of private lists, since a bug report goes to people without their key.
- 2026-12-08 (#252): every entry writes an id in full, never shortened, and names it after its kind, one name per kind: `node`/`nodes` (tree nodes), `list`/`lists`, `member`, `device`, `place`/`places` (storage locations), `window`/`windows` and `tab`/`tabs` (browser ids), `group` (browser tab groups). A role comes before the kind (`openerTab`, `windowNode`, `reopenNodes`); a plural holds ids, a count is `<kind>Count` or `count`. `view` entries keep the names of the view's message (`nodeId`, `listId`): they are the message with its allowed fields, and renaming them would let the cleaning of entries saved by older versions (`cleanOldEntries`) take fields under the new names from messages that carried text. The list is in `src/lib/diagnostics.ts`; the lint rule `tab-bat/log-ids` reports a shortened id, a field named `…Id`/`…Ids` and a count under a plural. Ids of private lists and of members of a list are in the log in full: the log holds identifiers, [0002](0002-private-data.md) has `scrubPrivate` replace those of private nodes, windows and tabs only, several entries (`list-loaded`, `list-parked`, `list-round-skipped`) had a private list's full id already, and [0011](0011-private-lists.md) counts a list's id and which devices write to it among what stays visible. What `scrubPrivate` replaces it still does, now also under the plural names (`tabs`, `nodes`, `groups`). Rejected: a short prefix (easier to read, but two ids can share it, and the tree in the saved file has the full ids, so a reader had to match by hand; for a random id it tells hardly less than the whole).
- 2026-12-08 (#254): the ids of a private list's entries, and of its open windows and tabs, are in the log too, like those of any other list; only the never-stored list (private windows) is replaced. Amended 2026-12-09 (#268): the number of a browser window that is a private (incognito) window is replaced wherever it appears (`window`, `links`), also when its node belongs to a private list that opens privately, and the browser events of such a window are skipped like those of any private window; node ids and tab numbers of a private list stay. A storage location does not see these entry ids (the list's packs are sealed whole with its key), so the texts do not say "as the storage locations see them". Kept because the ids are random and carry no content (no title, address, note or name), and replacing them would make bug reports about private lists unreadable for the same small gain; the privacy texts say that the log holds them.
- 2026-12-09 (#268): an id goes into the log as a value under its kind's name, never as a key: `scrubPrivate` looks at values only, so `links` is a list of `{ node, window }` instead of a map from window node to browser window. Rejected: teaching the filter to look at keys (a replaced key could clash with another, and every new map would need its own rule). A browser number counts as private when any window, tab or tab group with it is private, since the browser counts each kind on its own; a public id that shares the number is replaced too. That is seen mostly in Firefox, where windows, tabs and groups each count from small numbers, so with a private window open some public ids show as "(private)"; a check by the field's kind was rejected, since a wrong mapping from field name to kind (also the `view` names `id`, `targetId`) would leak. Entries saved by 1.3.0 are cleaned when loaded (`cleanOldEntries`): `links` of the old shape goes, and `apply-groups` of a private window has its groups replaced. That no id is a key is checked by the sink test (`expectNoSink` fails on a node id used as a key in a logged entry), for what the tests log; beyond that review holds it.

### Search

- The tree search filters by words in titles, addresses, notes and names (all words must match), or highlights matches in the whole tree. It is a pure function; rows are hidden, not removed, so large trees stay fast.
- "In your own words": stop words drop out, small typos count, results are ranked.
- Optionally the text of visited pages (meta data and the start of the text, http(s) only), with its permissions asked for when switched on and given back when off ([0015](0015-permissions-privacy.md)). Pages never opened are never fetched. Never private windows, never tabs of private lists ([0002](0002-private-data.md)).
- The address bar (keyword `tb`) suggests tabs and windows from the same search; private windows and private lists never appear, because the browser may store what was typed and chosen there.

## Rejected alternatives

- A denylist of log fields: new fields leaked by default. An optional "with addresses" log: not needed.
- A local language model for search by meaning: poor results, and the package became thirty times larger (extensions cannot load code at run time). Revisit when browsers ship built-in models.
- The browser's find in page: finds only what is rendered, not addresses.
