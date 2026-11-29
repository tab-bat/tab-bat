# 0014. Diagnostic log and search

The two features that read what the user has open: the diagnostic log for bug reports, and the search in the tree and the address bar.

## Context

Bug reports need to know what happened in which order, without exposing what the user browses. With thousands of tabs, finding something is a main use; people search in their own words, with typos. Both read content, so both are places where private data could leak ([0002](0002-private-data.md)).

## Decisions

### The diagnostic log: identifiers only

- A ring buffer of recent events (browser events, view actions, sync rounds, matching at startup) that the user can save and attach to a bug report.
- It contains identifiers, positions, counts and flags only: no titles, addresses, notes or names. Fields are allowed one by one (an allowlist), also for new message types; arrays appear as counts; address hashes are not used. Every new log entry goes through the same filter, and a test checks that no titles or addresses leak.
- That two tabs show the same page is said by a number per file (`page`, counted in the order of the tree), never by anything derived from the address.
- Private windows: their entries are skipped, identifiers of private nodes, windows and tabs are replaced by "(private)" (`scrubPrivate`), and the tree part of the saved file leaves out the nodes of private lists, since a bug report goes to people without their key.

### Search

- The tree search filters by words in titles, addresses, notes and names (all words must match), or highlights matches in the whole tree. It is a pure function; rows are hidden, not removed, so large trees stay fast.
- "In your own words": stop words drop out, small typos count, results are ranked.
- Optionally the text of visited pages (meta data and the start of the text, http(s) only), with its permissions asked for when switched on and given back when off ([0015](0015-permissions-privacy.md)). Pages never opened are never fetched. Never private windows, never tabs of private lists ([0002](0002-private-data.md)).
- The address bar (keyword `tb`) suggests tabs and windows from the same search; private windows and private lists never appear, because the browser may store what was typed and chosen there.

## Rejected alternatives

- A denylist of log fields: new fields leaked by default. An optional "with addresses" log: not needed.
- A local language model for search by meaning: poor results, and the package became thirty times larger (extensions cannot load code at run time). Revisit when browsers ship built-in models.
- The browser's find in page: finds only what is rendered, not addresses.
