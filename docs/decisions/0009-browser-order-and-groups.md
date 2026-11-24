# 0009. The browser decides the order of open tabs; groups both ways

Status: accepted

## Context

Users move tabs in the tab strip and in Tab-Bat. If both kept their own order, the tree would drift away from what the user sees.

## Decision

- For open tabs, the browser order wins. On every window sync a pure function keeps the longest increasing run of tabs and moves the others behind their predecessor; trees heal themselves.
- New tabs go under the tab they were opened from, if it is in the same window.
- Optional: Tab-Bat arranges the tab strip after the tree (children follow when dragged), and places a new tab under the current one.
- Tab groups sync both ways: read from the browser on every window sync; a pure group plan applies groups after move, restore and undo. A saved group gets a new browser group when its tabs open; a group that vanishes in the browser stays if it holds saved tabs.

## Rejected alternatives

- The tree as the only authority: extensions cannot control every move in the tab strip, and Chrome refuses some moves while the mouse is down.

## Consequences

- Pinned tabs cannot be grouped; the user is told.
- In Firefox, `tabs.group` always gets the window id.
