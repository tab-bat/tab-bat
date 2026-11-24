# 0043. Only a few of the browser's own pages open by themselves

Status: accepted; extended by [0046](0046-private-windows-get-only-web-pages.md); supersedes "the browsers' own pages" in the openable addresses of [0013](0013-data-from-outside.md)

## Context

[0013](0013-data-from-outside.md) let every address of the browsers' own schemes (`chrome:`, `edge:`, `brave:`, `opera:`, `vivaldi:`) and every `about:` page open by itself. Such addresses also come from outside: a member of a shared list, an imported or pasted file. A tab added on another device to a window open here opens without a click. Some of these pages act as soon as they open (the debug pages that quit, restart, crash or hang the browser) or open on a dialog that deletes or resets (`chrome://settings/clearBrowserData`, `.../resetProfileSettings`); which ones exist differs between browsers and versions.

## Decision

- Of the browsers' own pages, only the start pages of a short list open by themselves: new tab, settings, extensions, history, downloads and bookmarks (`chrome://settings`, also with a query, but not `chrome://settings/clearBrowserData`). Of `about:` pages only `about:blank`, `about:newtab` and `about:home`.
- All others open as the placeholder page, which names them as the browser's own pages and opens them with one click ("Open anyway"), as for `data:`. This holds also for addresses the user saved from their own tabs: where an address came from is not known when it opens.
- A list of what is harmless, not of what is dangerous: it does not need to follow every browser's new pages.
- Share codes still carry the browser's own pages (they open through the placeholder page).

## Rejected alternatives

- Refusing only the known debug pages: every browser and version has its own, and a missed one opens without a click.
- Remembering where each address came from: a new node field everywhere, for little gain over one click.

## Consequences

- Restoring a saved `chrome://flags` tab, for example, shows the placeholder page first.
- Not checked in a real browser which of these pages `tabs.create` refuses on its own; the rule does not depend on it.
