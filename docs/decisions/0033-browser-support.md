# 0033. Chrome and Firefox, from one code base

Status: accepted

## Context

Tab-Bat is built with WXT for both browsers. They differ in APIs and in what extensions may do.

## Decision

- Manifest V3 in both. Firefox has the fixed id `tab-bat@tab-bat` (the data depends on it; it never changes) and a minimum version for tab groups.
- Where Firefox lacks something, Tab-Bat degrades and says so: no display information (positions are not checked against screens), no favicon store, no `windows.onBoundsChanged` (positions are read on leaving a window), no local folder as storage location, no docking, no split view.
- Checks for the browser live only in `src/lib/platform.ts`.
- Development and tests use separate test browsers in `.browsers/`, never the everyday browser.

## Consequences

- Every feature says whether it works in Firefox, or names the limit.
