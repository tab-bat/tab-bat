# 0089. A dialog steps aside to show an entry in the tree

Status: accepted

## Context

The clean-up dialog lists entries to delete or keep; to decide, one wants to see an entry in its place in the tree: its window, what else is in there. The dialog is modal and as wide as a narrow tree window (the side panel, a small tree window), so it covers the tree, and the tree behind it cannot be used.

## Decision

- "Show in the tree" on an entry closes the dialog without ending it: its contents stay in the page (choice, open groups, mode), the list's scroll position is remembered. `TreeClient.reveal` then selects the entry, unfolds what hides it (`revealPlan` in `src/lib/tree/navigation.ts`: collapsed parents, a collapsed section, the closed archive, a collapsed list head) and scrolls to it, also in the virtual tree.
- A bar at the bottom of the tree says that the clean-up waits and offers "Back to clean-up" (the dialog comes back as it was, the focus on the button that was used) and "End clean-up". Opening the clean-up from the menu while it waits brings it back too, rather than starting over.
- The browser's own window or tab is not brought to the front: the tree is the context.

## Rejected alternatives

- Making the dialog non-modal and moving it aside: in a narrow tree window there is no aside, and a non-modal dialog over the tree hides the rows one wants to see.
- Closing the dialog and starting the clean-up over: the choice made so far would be lost.

## Consequences

- Other dialogs that list entries can step aside the same way.
- While the clean-up waits, the tree can change; the list is made anew from the tree when it comes back, as it is while it is open.
