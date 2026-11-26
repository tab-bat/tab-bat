# 0095. The page search leaves private lists out

Status: accepted; adds to [0004](0004-private-data-stays-private.md), [0020](0020-private-lists.md) and [0028](0028-search.md)

## Context

"Also search the text of pages" reads pages as they load and keeps part of their text in a database of its own on this device. Only tabs of private windows were left out. A private list whose windows are normal windows had its pages read and their text kept like any other, while [0004](0004-private-data-stays-private.md) says private data never reaches the page search. The texts never left the device, but they sat outside the list: not sealed with its key, not removed when the list was left or deleted here until the next tidying up, and read under an access the user gave for the search, not for that list.

## Decision

- No tab of a list kept private (`keptPrivate`: the private windows and every private list, also one that opens in normal windows) is read for the page search. `pageTextAllowed` in `src/lib/page-text.ts` decides it from the tab's entry in the tree; a tab the tree does not know is not read. It is asked in the queue, after the tab's entry exists, and again after the browser gave the text, before it is stored.
- What is kept for the addresses of a private list's tabs goes when the lists change (a list made private, here or elsewhere) and at the start (texts read by a version before this), also where a normal list holds the same address: who read it is not known.
- The regular tidying up keeps only the texts of addresses that a tab in a normal list has.
- An address that a normal list and a private list both have is read again from the normal list's tab and found for both: the text came from a page opened outside the private list.

## Rejected alternatives

- Saying in 0020 and 0028 that private lists opening in normal windows are searched like any other list: it leaves two meanings of "private" for the page search, and the principle with an exception.
- Keeping page texts per list, sealed with the list's key: a second store of private content beside the list, for a search that works without it by title, address and note.

## Consequences

- Pages of private lists are found by title, address and note only.
- Making a list public does not bring texts back; its pages are read when they load next.
