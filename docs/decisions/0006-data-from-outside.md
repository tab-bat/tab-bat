# 0006. Data from outside

How everything Tab-Bat did not make itself is checked before use: guards, limits, depth, and which addresses open by themselves.

## Context

Files, storage locations, the server, other devices, drag and drop and the clipboard can deliver anything, including addresses someone else chose. Every review found data that passed a check of its shape and still did harm: reserved ids or ids with path characters, names every object inherits, time stamps far ahead, values nested deeper than the code could handle, files and answers of any size.

## Decisions

### What is outside

- Outside is everything not made by this run of the code: files, storage locations, the server, other devices, messages, page addresses, the clipboard, drops, and what an older version stored.
- Every new input path names its guard and its limits.

### What a check covers

- No `JSON.parse(...) as T` for outside data; lint refuses it, and outside text is read with `parseAs(text, guard)`. Guards in `src/lib/guards.ts` (and next to the formats) check the shape; invalid items are skipped and logged once, never thrown. Fields with the wrong type count as missing.
- Besides the shape, a check covers ids (`isListId`, `isDeviceId`, `isNodeId`: no reserved ids, no path characters, no inherited names), sizes and lengths, counts, depth, and time stamps (bounded, and never steering this device's clock beyond the sync's time bound, [0009](0009-sync-engine.md)).
- A name from outside is looked up only in a `Map` or with `Object.hasOwn`.
- Settings from outside are checked per key and value (`src/lib/portable-values.ts`); a time in the future counts as now.
- Every bound lives in `src/lib/limits.ts`; guards import it from there. Decompression and reads have limits: a picked file or a download over its bound is refused before it is read. Texts over the length bound are cut on import and left out when they come in an event.
- Every exported guard is run against the hostile values in `src/lib/test/hostile.ts` (`src/lib/hostile.test.ts`): it never throws an error of another kind, never hangs, and never accepts what is not fair for the field. A new guard without an entry there fails the test.

### Depth

- Nothing deeper than `MAX_DEPTH` below the root reaches the tree or the view; deeper entries are lifted, never dropped. They go into the list's window "found again" with what hangs below them; deeper ones again further down.
- Files (backups, imports, pasted text) are made sound by `normalizeNodes`.
- A list's shared state taken into the tree (`applyShared`) is lifted in the tree as it is (not rebuilt), so that what is open stays linked to the browser; what is open, or holds something open, stays where it is. The lift is a change here like any other: it goes out as moves, and the other devices take the same shape. An entry nested too deep on this device is lifted too, the next time the list takes something in.
- A list that is read only here is made sound with `normalizeNodes` where its tree is built (`readOnlyNodes`), for showing only: nothing is written back or sent. Its window "found again" has the same id each time, so it stays open in the view. A read-only tree is walked one way, with a stack of its own and each node once (`tabsBelow`): the view, the search and the copy from it. One with more nodes than a backup may hold shows as not readable.

### Addresses that open by themselves

- Addresses open by themselves only with safe schemes (`openableUrl`): http(s), file, ftp, Tab-Bat's own pages, and a short list of harmless browser pages: the start pages of new tab, settings (also with a query, but not `chrome://settings/clearBrowserData`), extensions, history, downloads and bookmarks; of `about:` pages only `about:blank`, `about:newtab` and `about:home`. Private windows get only web pages ([0002](0002-private-data.md)).
- Everything else (`javascript:`, `data:`, `blob:`, `view-source:`, other extensions, the other browser pages) opens as a placeholder page where one click opens it anyway ("Open anyway"). This holds also for addresses the user saved from their own tabs: where an address came from is not known when it opens.
- It is a list of what is harmless, not of what is dangerous, so it need not follow every browser's new pages. Share codes still carry the browser's own pages; they open through the placeholder page.
- Following another device's active tab only goes to http(s). Links dropped into the tree are taken only with http(s) and file.

## Rejected alternatives

- Checking only the shape and trusting the rest to the code behind the boundary: every review found a place where that code trusted too much.
- Bounds next to each guard: they drifted apart (two copies of the passphrase rounds, two request timeouts).
- Refusing the sync events that make a chain too deep: the entries would be lost, and every device would have to agree on which ones. Making only the view walk without recursion: the tree window would still show thousands of nested levels, and the next reader would meet the unbounded tree again.
- Refusing only the known dangerous browser pages: every browser and version has its own, and a missed one opens without a click. Remembering where each address came from: a new node field everywhere, for little gain over one click.
