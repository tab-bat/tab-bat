# 0031. Interaction defaults

Status: accepted

## Context

Some people expect a single click to open a tab, others click to select and are surprised when a tab opens. Tabs Outliner offers both modes too, with single click as its main mode.

## Decision

- Double-click opens or brings to the front by default; a single click selects, like a file manager. Single-click mode is an option for those who prefer it; it is a user preference, so both stay, but double-click is the mode Tab-Bat is designed and tested for. Enter opens in both.
- A partly open window opens its remaining saved tabs on double-click (optionally only brings it to the front).
- Ctrl+C copies Markdown (sections, windows, tabs with notes); Ctrl+V reads Markdown or a list of addresses back as saved entries. "Copy with structure" adds a code that pastes back losslessly.
- Ctrl while dragging copies (⌥ on a Mac), Shift moves a section heading without its windows.
- Every user action is one undo step; dialogs name the action on their button; destructive entries come last.

## Rejected alternatives

- A private clipboard format: would need special clipboard access.

## Consequences

- Keyboard shortcuts are defined in one place and appear in the help and the settings.
