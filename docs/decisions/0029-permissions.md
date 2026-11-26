# 0029. Permissions: only what is needed, optional ones at the moment of use

Status: accepted; `scripting` among the fixed permissions is superseded by [0087](0087-scripting-asked-with-the-page-search.md)

## Context

Every permission is a warning at install time and a risk.

## Decision

- Fixed permissions are those without which Tab-Bat cannot work, preferably ones without an install warning (tabs, tab groups, storage, unlimited storage, alarms, scripting; in Chrome display info, favicons, side panel).
- Everything else is optional and asked for in the click that needs it: access to a WebDAV or server address, all sites for the page search, downloads for backups into the download folder. When a feature is switched off, its permission is given back; when a browser session starts, host permissions nothing needs are dropped (not on every start of the background: the settings page may hold access it has not saved an address for yet).
- New features need no new permission when possible (the address bar keyword needs none).

## Consequences

- A new permission is a decision of its own, with its justification for the stores.
