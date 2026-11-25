# 0063. Moving or copying out of a private list asks first

Status: accepted; extends [0020](0020-private-lists.md) and [0021](0021-private-windows.md)

## Context

The question before a move looked only at "opens privately" (0021: the browser cannot move tabs between private and normal windows). Dragging, or copying, entries out of a private list whose windows are normal windows into a normal list was a plain move: from then on they were stored and synced with the normal list, without the private list's key, and nothing said so. The same held between two private lists (different keys, different members) and out of the private windows into a list that stores them.

## Decision

- Moving or copying entries out of a list kept private (`keptPrivate`: every private list and the private windows) into any other list asks first: "leaves the private list X", stored and synced with the list they go to, without X's key. One function decides which lists a move leaves (`privateListsLeft`).
- Going into the private windows is not leaving in this sense: nothing is stored there. That move keeps its own question (saved entries become ones kept nowhere).
- A move with several reasons (between private and normal windows, into the private windows, out of a private list) asks once, with all of them in one dialog.
- "Understood, do not ask again" switches the question off; the settings switch it on again (Settings → Private windows), apart from the question about private and normal windows.
- The background refuses a move or copy out of a private list without the user's yes (`leave` in the message), like the move between private and normal windows without `reopen`: a view path that forgets to ask leaves the entries where they are.
- Merging windows does not go between private and normal windows (the browser cannot move the tabs); such windows stay as they are.

## Rejected alternatives

- Recording that a drag is explicit enough: a drag or Ctrl+drag is easily made into the wrong list, and nothing shows that the entries lose the protection of the key.

## Consequences

- "Take the open windows into this list", the deletion of a list (its open windows move to another list) and leaving a list have questions of their own and do not go through this one.
