# 0088. Saved tabs of private lists load no icons from their sites

Status: accepted

## Context

Showing a tab's icon may load it from its site. For a saved tab that tells the site, by the network address, that and when the list is shown on this device, also for entries another device added. [0004](0004-private-data-stays-private.md) already kept private windows and lists that open privately off the network; private lists whose windows are normal windows still loaded the icons of their saved tabs.

## Decision

- A tab's icon comes from its site only if its list is not private, or if the list is private (`keptPrivate`), does not open privately, and the tab is open (the browser has loaded the page then anyway). `iconFromSite` in `src/lib/favicon.ts` decides it; the tree, the quick list and the read-only lists of other devices use it.
- Otherwise only the browser's icon store (Chrome's favicon API, which needs no network) or an icon that needs no network (`data:`, `blob:`); without one, the neutral icon. Firefox has no icon store: saved tabs of private lists show the neutral icon until they are open.

## Rejected alternatives

- Keeping site icons for private lists that open in normal windows: their saved entries would still tell sites when the list is viewed.
- A cache of icons of its own: one more place where entries of private lists would be kept.

## Consequences

- Private lists look plainer in Firefox while closed.
