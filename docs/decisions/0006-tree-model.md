# 0006. Tree model: windows on top, lists per entry, sections as separators

Status: accepted

## Context

Tabs Outliner showed that a tree of windows, tabs and notes works. Tab-Bat added tab groups, sections and several lists.

## Decision

- Node types: `root`, `window`, `tab`, `group`, `note`, `separator`. What may contain what is defined in one place (`src/lib/tree/rules.ts`): windows only under the root, groups only directly in a window and never nested, tabs only somewhere inside a window (also under tabs and notes), notes and separators anywhere, separators hold nothing.
- Tabs can be nested under tabs. This hierarchy exists only in Tab-Bat; the browser knows a flat strip.
- Sections are not folders: a separator on the top level starts a section, and the windows below it belong to it up to the next separator. Dragging a heading moves its block.
- Several lists (see 0015) share one tree: there is no list node; every top-level entry carries a `listId`, and its children belong to the same list. Entries without one belong to the first list (`main`).

## Rejected alternatives

- Windows inside windows as in Tabs Outliner: sections and merging windows cover it with a flat top level.
- A node per list under the root: much code assumes windows hang directly under the root.

## Consequences

- Per-list views (list order, sections, archive, quick list, undo) filter the top level by `listId`.
- A new node type or field has to be handled by backup, import, sync and normalization (see 0012, 0016).
