# 0002. Pure logic, thin browser glue

Status: accepted

## Context

An extension spends most of its code reacting to browser events. Logic mixed into event handlers and components cannot be tested without a browser, and early on several bugs (lost data, leaks of private data) went unnoticed because the code that decided was not tested.

## Decision

- Decisions live in pure functions in `src/lib/` with unit tests: tree operations, matching windows after a restart, merging events, which backups to drop, which addresses may open, what a drop means, and so on.
- Browser APIs are called from thin layers: the background (`src/lib/background/`, with `tracker.ts` only wiring events, settings, messages and startup) and the views (`src/entrypoints/`). Background modules get their dependencies injected (store, broadcast, clock, settings) so they can be tested too.
- Components and `TreeClient` hold view state and send messages; they do not decide. Database reads from views go through `src/lib/storage/read.ts`.
- Checks for the browser in use live only in `src/lib/platform.ts`.

## Rejected alternatives

- Testing mainly through the browser: slow, and many paths (sleeping service worker, sync between devices, damaged files) are hard to reach there.

## Consequences

- New logic that sits in a component or event handler is moved to `src/lib/` before it gets a test.
- `TreeClient` has a small test environment (`tree-client.test.ts`: a fake port, no page) for what it does with messages; logic there is still a reason to pull it out.
- The browser tests (see 0033) cover what only a browser can show.
