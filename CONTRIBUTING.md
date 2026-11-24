# Contributing to Tab-Bat

Thanks for helping. This file says how work is done here; the README says how to build and run Tab-Bat.

## Before you start

- Read the principles below and the [decisions](docs/decisions/README.md) that touch your change, and the matching sections of [PITFALLS.md](docs/PITFALLS.md).
- For anything larger than a small fix, open an issue first and describe what you want to change and why.
- [docs/FEATURES.md](docs/FEATURES.md) describes what Tab-Bat can do.

## Principles

1. **No data loss.** Every change is saved at once. When in doubt, keep an entry as saved instead of deleting it. Anything that deletes in bulk takes a backup first and is one undo step. ([0003](docs/decisions/0003-keep-when-in-doubt.md))
2. **Logic as pure, unit-tested functions**, separate from the browser APIs. ([0002](docs/decisions/0002-pure-logic-thin-browser-glue.md))
3. **Private data stays private.** Nothing from private windows reaches the database, sync, backups, the diagnostic log, the page search, caches or the browser's own stores, unless the user explicitly asks for it. Every new place that stores or sends something checks this. ([0004](docs/decisions/0004-private-data-stays-private.md))
4. **Data from outside is checked at the boundary.** ([0013](docs/decisions/0013-data-from-outside.md))

## How to work

- **Language:** everything in the repository is English: code, comments, tests, documentation, commit messages. Other languages exist only as translations of the app's texts. ([0001](docs/decisions/0001-english-in-the-repository.md))
- **Issues and pull requests:** one pull request per change, linked to its issue ("Fixes #12"). Commit messages say what changed and why.
- **Decisions:** a change that makes a lasting decision adds a record in `docs/decisions/`; changing a decision adds a new record that supersedes the old one. Comments explain why the code is as it is; they do not point to issues for that.
- **Pitfalls:** a bug that teaches something general gets a line in `docs/PITFALLS.md`.
- **Checks:** run the checks in [docs/RELEASING.md](docs/RELEASING.md#1-checks) before you open a pull request.

## Checklist for changes

The pull request template repeats this list. Tick what applies; for what does not, say why in one line.

- **Help** describes the change (`src/lib/i18n/messages/help.ts`, with the words from the glossary). English is enough: the maintainers add or help with the other languages the app offers. The same holds for every other user-facing text.
- **Info texts** fit: hints in the settings, tooltips, empty states, error messages, links "More in the help".
- **Feature description** (`docs/FEATURES.md`) is updated.
- **Store and website texts, screenshots:** checked whether they need a change. Decide whether the change deserves a line in the "what's new" notes for users.
- **Tests:** logic as pure functions with unit tests, including failures and limits (empty, very large, broken input); a regression test that fails without the fix; a browser test when browser events, restarts or sync are involved.
- **No data loss:** what happens on interruption, restart, sync and undo? A backup before anything that deletes.
- **Private data:** does anything reach the database, sync, backups, the log, the search, a cache or the browser itself?
- **Security:** addresses and data from outside (files, storage locations, server, drag and drop, paste) are checked; no new permission without need ([0029](docs/decisions/0029-permissions.md)).
- **Firefox:** it works there too, or the limit is named.

## Code

- **Where things go:** logic in `src/lib/` (tree in `tree/`, lists in `lists/`, sync in `sync/` and `shared/`, storage in `storage/`); browser glue in `src/lib/background/` (`tracker.ts` only wires; logic goes into the modules next to it, with dependencies injected); views in `src/entrypoints/` hold state and send messages. Browser checks only in `src/lib/platform.ts`. Database reads from views only through `src/lib/storage/read.ts`.
- **TypeScript:** strict; no `any`, no `@ts-ignore`; no `JSON.parse(...) as T` for outside data (use the guards in `src/lib/guards.ts`); every silent `catch` says why.
- **Settings:** defined in `src/lib/settings.ts`; when a setting is renamed in code, its storage key stays. A new setting is either device-only or belongs to a portable group with a validator.
- **Node fields:** a new field is decided explicitly. Every field is backed up and checked on import (`FIELDS` in `src/lib/tree/field-checks.ts`), unless it is device-only (`DEVICE_FIELDS` in `src/lib/tree/types.ts`, like the browser ids); the compiler rejects a field that is in neither; a field that should reach other devices is also added to `SHARED_FIELDS` (`src/lib/shared/crdt.ts`). A new field does not raise the backup version; a new node type or file section does.
- **Lists defined once:** a list of message types, fields or groups exists in one place and is imported everywhere.

## Tests

- `npx vitest run` for unit tests; small trees come from `src/lib/tree/test-tree.ts`. Use a fixed seed and an injected clock; prefer comparing whole tree states.
- The background's handlers (browser events, the views' requests, undo) run in tests through `src/lib/background/test-background.ts`: the real queue, lists and database with fakes for the browser and the views.
- Merge and order algorithms have randomized tests with several simulated devices; they assert that all devices agree **and** that nothing is lost.
- A known bug not fixed yet is recorded as `it.fails` (unit) or `todo` (browser test) until it is fixed.
- `npm run test:browser` runs the browser tests in the headless test Chrome (`npm run browsers:install` first). Stub `system.display` (headless Chrome crashes otherwise); to put the service worker to sleep, use `ServiceWorker.stopWorker`.
- Test with real sizes when performance matters: about 450 windows and 6000 tabs.

## Texts and interface

- **Glossary:** one word per thing ([src/lib/i18n/GLOSSARY.md](src/lib/i18n/GLOSSARY.md)): tree, list, storage location, device, sync, backup, key, private window, private list. `terms.test.ts` rejects words marked as not to use.
- **Languages:** every user-facing text exists in every language the app offers (TypeScript checks this), written for each language, not translated word by word. A contribution in English is enough; the maintainers help with the rest. Texts with counts are functions of the count. In German, address the user informally ("du").
- **Wording:** say what an option does, not why it exists; say "browser", not "Chrome", unless it is Chrome only. "›" marks a submenu, "…" an entry that opens a dialog or asks for input.
- **Errors** go through `explainError` with a next step; raw error messages never reach the interface.
- **Questions** use the shared dialog (`confirmAction`, `chooseAction`, `askText` in `src/lib/ui/ask.svelte.ts`), never `confirm()`, `prompt()` or `alert()`. The button names the action as a verb, cancel is on the left, destructive actions are red with the focus on cancel. Destructive entries come last, after a separator. A "don't ask again" can be undone in the settings.
- **Menus:** fixed group order (open/show, arrange, properties, insert, copy, close/delete); keyboard support through `src/lib/ui/menu-keys.ts`.
- **Styles:** colours and spacing are CSS variables (`app.css`: `--space-*`, `--radius-*`, `--on-accent`, `--on-color-*`); buttons use `.btn`, `.btn-primary`, `.btn-danger`, `.btn-icon`. Motion uses `--motion` and respects "reduce motion".
- **Accessibility:** text contrast at least 4.5:1 and icons 3:1 in every theme (`contrast.test.ts`); hit targets at least 24×24 px; colour is never the only signal; icons with meaning have an `aria-label`; every dialog has `aria-labelledby`; status messages go to a live region; keyboard shortcuts are ignored while a button, select, link or menu has focus.
- **Shortcuts** are defined in `src/lib/shortcuts.ts`, which feeds the help and the settings.
- **Visual changes:** before and after screenshots, light and dark, in the pull request. Images in the settings and the store screenshots are generated from the real view (`npm run options-images`, `npm run screenshots`).

## Releases

See [docs/RELEASING.md](docs/RELEASING.md). What changed for users goes into [CHANGELOG.md](CHANGELOG.md).

## Working with AI assistants

`CLAUDE.md` points AI assistants to these files. The same rules apply to people and AI: the principles, the checklist, English in the repository, and naming in the pull request what was not checked.
