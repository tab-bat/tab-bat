# 0030. One tree window; a side panel for the current window

Status: accepted

## Context

Tabs Outliner has one global window. Browsers offer side panels, but they belong to one browser window.

## Decision

- Tab-Bat has one tree window (a popup window). A second click on the toolbar button brings it to the front; a window the browser restored is reused. Its saved position is used only if enough of it is on a screen. It opens when the browser starts (optional).
- The side panel (Chrome) or sidebar (Firefox) shows only the current window: the full tree took seconds to render there with thousands of entries.
- Docking (Chrome only) keeps the tree window at the edge of its screen, and optionally browser windows beside it; only on clear triggers, never while the user moves a window. New windows from Tab-Bat open on Tab-Bat's screen.

## Rejected alternatives

- The full tree in the side panel.

## Consequences

- Placement cannot be checked on Wayland or without screen information (Firefox); the README names the workaround.
