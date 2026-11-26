# 0087. `scripting` is asked for with the page search

Status: accepted; replaces the part of [0029](0029-permissions.md) that counted `scripting` among the fixed permissions

## Context

[0029](0029-permissions.md) kept `scripting` fixed: it has no install warning, and it reads nothing without the optional access to all pages. Still, it is held by every install although only "Also search the text of pages" (off by default) uses it, and Tab-Bat holds only what it uses. Chrome and Firefox both accept `scripting` among the optional permissions; Firefox grants it without a question of its own (`OptionalPermissionNoPrompt` in its schema).

## Decision

- `scripting` is an optional permission in both browsers. Switching the page search on asks for access to all pages and `scripting` in one `permissions.request` in the click (`pageTextAccess` in `src/lib/permissions.ts`); switching it off gives both back.
- The background reads a page only when the browser confirms both, and checks that the `scripting` API is there.
- The access keeper counts `scripting` like an origin (`permission:scripting`): needed while the page search is on, given back otherwise, by the same rules (a sweep only at a new browser session). It looks only at `scripting`, never at the fixed permissions or at `downloads` and `cookies`, which their own switches give back.
- **Installs from before.** Whether a browser keeps a permission that moves from fixed to optional in an update is not something to rely on. With the page search on and the access missing, nothing new is read and nothing is deleted: the stored page texts stay and are still searched. The settings show a notice under the switch with a button that asks again in its click, and the first view after a new browser session (which includes the start after an update) says it once.

## Rejected alternatives

- Keeping `scripting` fixed: simpler, but one more permission held for a feature that is off for most users.
- Switching the page search off when the access is missing: that deletes the stored page texts, which the user did not ask for.
- Asking again by itself at the start: a request needs a click.

## Consequences

- The store listings and PRIVACY.md list `scripting` as optional.
- Browser tests that need the page search add `scripting` next to `<all_urls>` to the manifest of their copy of the extension (`extensionCopy({ permissions })`).
