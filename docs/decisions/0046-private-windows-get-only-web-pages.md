# 0046. Private windows get only web pages; private lists open only privately

Status: accepted; extends [0021](0021-private-windows.md) and [0043](0043-few-browser-pages-open-by-themselves.md)

## Context

Chrome cannot show an extension's own pages in a private window when the extension runs "spanning". A tab of a private window that Tab-Bat opened through its placeholder page landed in a normal window instead, and with it its address and its entry. Read-only private lists opened and copied their entries like any other list, and a list that stopped opening privately kept its private windows open.

## Decision

- A tab that goes into a private window never opens as one of Tab-Bat's own pages. Only web pages (and local files in Chrome) open there; any other entry stays saved in its list, and a notice names it. If the browser puts such a tab into another window than asked, it is closed at once and the entry stays where it was. A window whose kind cannot be told counts as private.
- Entries of a read-only private list open only in a new private window and are not copied into another list.
- When a list stops opening privately, by any path and on any device, its open windows close, saved in it, with a notice.

## Rejected alternatives

- A confirmation before opening a read-only private list's entries in a normal window: one wrong click puts the address into the browser's history.
- Leaving the private windows open when a list stops opening privately: every page opened in them later would be saved as if from a normal window, and for a list made public, unsealed.

## Consequences

- `view-source:`, `data:`, most browser pages and other extensions' pages of private lists cannot be opened from Tab-Bat; they stay saved.
- Also closed is a normal window still in the list from before "open privately" was switched on (saved first).
