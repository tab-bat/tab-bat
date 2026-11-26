# 0028. Search: local, no AI; the address bar leaves private entries out

Status: accepted

## Context

With thousands of tabs, finding something is a main use. People search in their own words, with typos.

## Decision

- The tree search filters by words in titles, addresses, notes and names (all words must match), or highlights matches in the whole tree. It is a pure function; rows are hidden, not removed, so large trees stay fast.
- "In your own words": stop words drop out, small typos count, results are ranked. Optionally the text of visited pages (meta data and the start of the text, http(s) only, never private windows, never tabs of private lists: [0095](0095-the-page-search-leaves-private-lists-out.md)), with the all-sites permission asked for when switched on and given back when off. Pages never opened are never fetched.
- The address bar (keyword `tb`) suggests tabs and windows from the same search; private windows and private lists never appear, because the browser may store what was typed and chosen there.

## Rejected alternatives

- A local language model for search by meaning: poor results, and it made the package thirty times larger (extensions cannot load code at run time).
- The browser's find in page: finds only what is rendered, not addresses.

## Consequences

- Revisit search by meaning when browsers ship built-in models.
