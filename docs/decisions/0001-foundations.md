# 0001. Foundations

The rules every change follows: the language of the repository, where logic lives, and keeping data when in doubt. The short form is in [CONTRIBUTING.md](../../CONTRIBUTING.md); this file says why.

## Context

- Tab-Bat started as a one-person project with German tickets and commit messages. It is public, and other developers should find their way without knowing German.
- An extension spends most of its code reacting to browser events. Logic mixed into event handlers and components cannot be tested without a browser, and early on several bugs (lost data, leaks of private data) went unnoticed because the code that decided was not tested.
- People keep thousands of tabs in Tab-Bat for years. Losing a window or a list is the worst thing that can happen; keeping one entry too many costs a click.

## Decisions

### English in the repository

- Everything in the repository is English: code, names, comments, tests and test data, script and server output, documentation, commit messages.
- Other languages exist only as translations of the app: their parts of `src/lib/i18n/messages/*` and `public/_locales/`, tests that check texts in those languages, and their terms in the glossary. Today that is German.
- English is the source language of the app's texts; a contribution in English is enough. How further languages come in (who translates, how complete they must be) is decided when the first one is offered.
- When in doubt whether a text is a translation or repository text: if users see it in the app, it belongs to `src/lib/i18n/messages` in both languages; everything else is English only.
- Code does not refer to tickets or issue numbers to explain itself; a comment says why, or points to a decision. A dated paragraph in a decision may name the issue it came from.

### Pure logic, thin browser glue

- Decisions live in pure functions in `src/lib/` with unit tests: tree operations, matching windows after a restart, merging events, which backups to drop, which addresses may open, what a drop means, and so on.
- Browser APIs are called from thin layers: the background (`src/lib/background/`, with `tracker.ts` only wiring events, settings, messages and startup) and the views (`src/entrypoints/`). Background modules get their dependencies injected (store, broadcast, clock, settings) so they can be tested too.
- Components and `TreeClient` hold view state and send messages; they do not decide. Database reads from views go through `src/lib/storage/read.ts`. `TreeClient` has a small test environment (`tree-client.test.ts`: a fake port, no page) for what it does with messages; logic there is still a reason to pull it out.
- New logic that sits in a component or event handler is moved to `src/lib/` before it gets a test.
- Differences between the browsers stay in one place; see [0017](0017-browser-support.md).
- The browser tests cover what only a browser can show (see [0018](0018-tests-tooling.md)).

### Keep when in doubt: no data loss

- Every change is saved immediately. Write failures are not lost: what could not be saved goes out with the next write (`UnsavedChanges`).
- When the code cannot tell whether something should go, it stays: an open tab that cannot be matched after a restart becomes a saved tab; a closed window whose tabs are partly saved keeps them; entries whose parent is gone go to a saved window "Found again"; a private list whose key does not fit is locked, not deleted; a list deleted on another device that is still in use here is kept and the user asked (see [0008](0008-lists.md)).
- Anything that deletes in bulk (delete all, replace on import, delete or leave a list, shrink an archive, clean up) takes a backup first, and is one undo step where possible.
- The tree repairs itself and never throws: orphans are reattached, cycles broken (`Tree.repair`, `Tree.heal` in `src/lib/tree/tree.ts`).
- Nothing in a storage location is deleted right away by one device for another: tombstones, and folders set aside under `_removed/` for 30 days.
- Every new path that removes data has to say what happens when it is interrupted, restarted, synced or undone. Property tests assert that nothing is lost, not only that devices agree.

## Rejected alternatives

- A CI check that rejects text in other languages: not worth it. The rule is written down here and in `CONTRIBUTING.md`, for people and AI assistants alike.
- Testing mainly through the browser: slow, and many paths (sleeping service worker, sync between devices, damaged files) are hard to reach there.
- Asking the user in every unclear case of keeping or deleting: too many questions, and most cases happen in the background (browser shutdown, sync).
