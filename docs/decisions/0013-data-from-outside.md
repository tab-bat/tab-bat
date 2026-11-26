# 0013. Data from outside is checked at the boundary

Status: accepted; what "checked" covers is set out in [0054](0054-what-a-check-at-the-boundary-covers.md); "the browsers' own pages" among the addresses that open by themselves is superseded by [0043](0043-few-browser-pages-open-by-themselves.md)

## Context

Files, storage locations, the server, other devices, drag and drop and the clipboard can deliver anything, including addresses someone else chose.

## Decision

- No `JSON.parse(...) as T` for outside data. Guards in `src/lib/guards.ts` (and next to the formats) check the shape; invalid items are skipped and logged once, never thrown. Fields with the wrong type count as missing.
- Settings from outside are checked per key and value (`portable-values.ts`); a time in the future counts as now.
- Decompression and reads have limits.
- Addresses open by themselves only with safe schemes (`openableUrl`): http(s), file, ftp, about, the browsers' own pages (narrowed by [0043](0043-few-browser-pages-open-by-themselves.md)) and Tab-Bat's own pages. Others (`javascript:`, `data:`, `blob:`, `view-source:`, other extensions) open as a placeholder page where one click opens them anyway. Following another device's active tab only goes to http(s). Links dropped into the tree are taken only with http(s) and file.

## Consequences

- Every new input path names its guard and its limits.
