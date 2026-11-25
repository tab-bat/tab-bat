# 0021. Private windows: a list in memory; crossing only by a confirmed move

Status: accepted; extended by [0052](0052-one-writer-for-an-entrys-list.md), [0046](0046-private-windows-get-only-web-pages.md) and [0063](0063-leaving-a-private-list-asks.md)

## Context

Private windows should be as usable in Tab-Bat as others, but nothing about them may be stored. Browsers cannot move tabs between private and normal windows.

## Decision

- Private windows are the special list `private` ("Private windows") with the full feature set (nesting, notes, names, groups, drag, undo), kept only in memory and in `storage.session` (memory only, gone with the browser) so they survive the service worker sleeping. Closing one removes it entirely.
- A private list can open its windows privately (`openPrivately`). Such a list is stored, encrypted and visible only to devices with its key: the way to carry private windows across one's own devices. New private windows go to the chosen default private list.
- Between private and normal, entries move only by an explicit, confirmed move (closed, moved, reopened as the other kind), never by any other path. Protection depends only on the list id: no action may put a private entry into a normal list except that move. When a list is deleted or left, its open private windows go to "Private windows".

## Rejected alternatives

- Excluding private windows (an early version did): users wanted them in the tree.

## Consequences

- Every code path that changes a list id checks privacy.
