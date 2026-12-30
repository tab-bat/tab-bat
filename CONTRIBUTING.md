# Contributing to Tab-Bat

Thanks for helping. This file says how work is done here; the README says how to build and run Tab-Bat.

## Before you start

- Read the principles below and the [decisions](docs/decisions/README.md) that touch your change, and the matching sections of [PITFALLS.md](docs/PITFALLS.md).
- For anything larger than a small fix, open an issue first and describe what you want to change and why.
- [docs/FEATURES.md](docs/FEATURES.md) describes what Tab-Bat can do.

## Licence of contributions

Tab-Bat is licensed under the [AGPL-3.0-or-later](LICENSE), with the terms for its name and icon in [NOTICE](NOTICE). Contributions come in under the same licence, with the [Developer Certificate of Origin](https://developercertificate.org/): sign off each commit (`git commit -s`, which adds a `Signed-off-by:` line with your name and address) to certify that you wrote it or may give it under this licence. There is no contributor licence agreement. Why: [decision 0019](docs/decisions/0019-project.md). Security problems are reported privately, see [SECURITY.md](SECURITY.md).

The name and address in your commits and in the sign-off become public with the pull request and stay public. Which address you use is your choice: to keep yours private, set git to your GitHub noreply address (GitHub → Settings → Emails, "Keep my email addresses private" shows it; `git config user.email "<id>+<name>@users.noreply.github.com"`). The check "Nothing private published" warns about any other address and does not fail for it. In a pull request from a fork it says that the personal terms were not checked: that is as it should be, they are the maintainers' and are checked after the merge ([decision 0019](docs/decisions/0019-project.md)).

## Principles

1. **No data loss.** Every change is saved at once. When in doubt, keep an entry as saved instead of deleting it. Anything that deletes in bulk takes a backup first and is one undo step. ([0001](docs/decisions/0001-foundations.md))
2. **Logic as pure, unit-tested functions**, separate from the browser APIs. ([0001](docs/decisions/0001-foundations.md))
3. **Private data stays private.** Nothing from private windows reaches the database, sync, backups, the diagnostic log, the page search, caches or the browser's own stores, unless the user explicitly asks for it. Every new place that stores or sends something checks this. ([0002](docs/decisions/0002-private-data.md))
4. **Data from outside is checked at the boundary.** ([0006](docs/decisions/0006-data-from-outside.md))

## Rules that follow

Every review so far found the same kinds of mistake. These rules name them; the checklist asks for each.

1. **Nothing read before an `await` is trusted after it.** Decide and write inside one queue step, on the state as it is then. Shared state (the lists, a record, a setting) is changed by an edit function `(now) => next`, never by writing back a copy; no function takes the whole value to store. Undo and sync apply a change to the state as it is, they do not put an old object back.
2. **The work first, the marker last.** Anything that says "done", "seen", "known", "sent" or "read" (a cursor, a record, a flag, a status, a notice to the user) is stored only after what it stands for is saved, and claims only what was applied, not what was seen. Deleting, forgetting and tidying up come after the write they depend on has succeeded. Ask for every pair of writes: what if it stops between them?
3. **No conclusion from what is missing.** An error, a timeout, an unreadable file, a location not read in this round and a device that did not answer mean "unknown", never "not there", "deleted" or "done". Unknown keeps things as they are and tries again. One failing list, location or file does not stop the others.
4. **Outside is everything not made by this run of the code**: files, storage locations, the server, other devices, messages, page addresses, the clipboard, and what was stored by an older version. At the boundary it gets a guard (`src/lib/guards.ts`, `isListId` and its like) that checks type, id, size, count, depth and time against this device's own, with the bounds of `src/lib/limits.ts` (every guard is tried with the values of `src/lib/test/hostile.ts`, `src/lib/hostile.test.ts`); a name from outside is looked up only in a `Map` or with `Object.hasOwn`. Past the boundary, ids carry their checked type.
5. **An entry changes its list in one place only.** Between a private and a normal list only the move the user confirmed crosses; undo, repair, import, restore, sync and fallbacks keep an entry in its list or leave it out. "Is this private?" is asked through one function. A new place that stores, sends, logs, names a file or shows a notice is a sink and goes into the sink test.
6. **An error is handled or passed on.** A catch that neither rethrows nor reports says what the caller does next, in a comment starting `ignore:`; what follows a failed step must not delete, forget or mark as done. What deletes by itself skips what the user chose to keep, and deletes only after its backup is stored.
7. **One place for each rule.** A list of names, a predicate, a copy of state and a way into a state exist once. When fixing a bug, search for its siblings (the same check on other paths, the same state reached another way) and say in the pull request what was searched.

## How to work

- **Language:** everything in the repository is English: code, comments, tests, documentation, commit messages. Other languages exist only as translations of the app's texts. ([0001](docs/decisions/0001-foundations.md))
- **Issues and pull requests:** one pull request per change, linked to its issue ("Fixes #12"). Commit messages say what changed and why.
- **Branches:** work for the next version starts from its release branch (`release/1.1.0`, named like the milestone) and goes back into it; a small fix of the released version starts from `main`. Open a pull request against the branch you started from. Local builds from any branch but `main` show "-dev" and the commit after the version. ([0019](docs/decisions/0019-project.md))
- **Before a larger change** (new behaviour, or anything in sync, storage, private data or closing windows): before the first line of code, assume it was released and failed, and write down up to five likely reasons, above all cases the task does not name and combinations of them (a list renamed meanwhile, a second storage location, a stop at the wrong moment). The [checklist](#checklist-for-changes) asks the same of every change; this asks what is special about this one. Each reason gets a test, or a point on the list of what to try by hand; one that speaks against the approach changes the approach first. The list goes into the issue or the pull request and to the reviewer, who looks beyond it. For a security problem not fixed in a released version yet, it stays out of both ([SECURITY.md](SECURITY.md)).
- **Decisions:** `docs/decisions/` has one file per topic that states what holds now. A lasting decision on an existing topic amends that file with a dated paragraph naming the issue, and removes what it supersedes; a new file only for a genuinely new topic. Record a decision only when there were real alternatives and someone would later ask "why is it so?"; otherwise a code comment or a line in FEATURES.md is enough. See the [rules](docs/decisions/README.md#rules). Comments explain why the code is as it is; they do not point to issues for that.
- **Pitfalls:** a bug that teaches something general gets a line in `docs/PITFALLS.md`, ending in the test that holds it: ``(test: `path`, "name of the test")``, or `whole file` after the path when no single test is meant. `npm run check:pitfalls` looks the file and the name up, so a renamed test takes its line along.
- **Checks:** before you open a pull request, run the targeted checks (`npm run check:changed -- --since <the branch you started from>`): they run what your change can have broken. The full checks (`npm run check:release`) run before each review with Fable and at the release, and CI runs everything but the mutation spot check on each push. See [docs/RELEASING.md](docs/RELEASING.md#1-checks).

## Checklist for changes

The pull request template repeats this list. Each item is a question; for "no" or "does not apply", say why in one line.

**Data and privacy**

1. **Stops in between:** if the background stops, or a write fails, between any two writes of this change, is nothing lost and no marker ahead of its work? (rule 2)
2. **Meanwhile:** does everything decided after an `await` look at the state again, and is shared state changed by an edit, not written back? (rule 1)
3. **Unknown is not gone:** does every error, timeout and missing answer keep things as they are, and does one failing list or location leave the others running? (rules 3, 6)
4. **Deleting:** does everything this change deletes, forgets or prunes have an undo step or a backup that is stored before it, and does it skip what the user chose to keep?
5. **Lists:** can an entry change its list through this change only by the confirmed move, also on undo, repair, import, sync and when something fails? (rule 5)
6. **Sinks:** does nothing private reach the database, sync, backups, the diagnostic log, the search, caches, file names, notices or the browser itself, and is every new sink in the sink test (`expectNoSink` in `src/lib/background/test-background.ts`; a new message or browser event gets its row in `private-sink-table.test.ts`)?

**Outside and platform**

7. **Outside:** is everything that comes from a file, a storage location, the server, another device, a message, an address or older stored data checked at the boundary for type, id, size, depth and time, and are its names looked up only among own properties? No new permission without need? (rule 4, [0015](docs/decisions/0015-permissions-privacy.md))
8. **Other participants:** can someone who holds only the storage key, or one faulty device, at most add to what others have, never delete, expose or block it?
9. **Browser:** is it right when the event wakes the background, in a private window, and in Firefox, or is the limit named? Was what the browser really does checked in the test browser rather than assumed?

**Tests**

10. **Tests:** is the logic outside the glue, with tests for failures and limits; does each guard have a test that fails when the guard is removed (tried); is there a browser test when browser events, restarts or sync are involved; does `npm run coverage` pass?
11. **Siblings:** for a fix: were the other paths to the same state, and the other places with the same check, searched and named in the pull request? (rule 7)

**Texts and records**

12. **Help and texts:** do the help (`src/lib/i18n/messages/help.ts`), hints, tooltips, empty states, error messages (with a next step) and `docs/FEATURES.md` describe the change, with words from the glossary? English is enough: the maintainers add or help with the other languages the app offers.
13. **Outside texts:** were the store texts, the website (`website/`, changed in the same change where it says something that is no longer true; [its README](website/README.md)), the store's data declarations, the privacy policy (`docs/PRIVACY.md` and its German version `docs/PRIVACY.de.md`, which change together and which the website shows as they are), the README and the screenshots checked?
14. **Records:** is a lasting decision recorded in its topic's file in `docs/decisions/`, a PITFALLS line with its test for a bug that teaches something general, and a line in the changelog? Does a change that users notice add its news for the line "What is new" with the change, in its milestone's entry in `src/lib/i18n/messages/news.ts` (a title of a few words, a sentence, the part of the help) ([0020](docs/decisions/0020-news.md))?

## Code

- **Where things go:** logic in `src/lib/` (tree in `tree/`, lists in `lists/`, sync in `sync/` and `shared/`, storage in `storage/`); browser glue in `src/lib/background/` (`tracker.ts` only wires; logic goes into the modules next to it, with dependencies injected); views in `src/entrypoints/` hold state and send messages. Browser checks only in `src/lib/platform.ts`. Database reads from views only through `src/lib/storage/read.ts`.
- **TypeScript:** strict; no `any`, no `@ts-ignore`; no `JSON.parse(...) as T` (use `parseAs` with a guard from `src/lib/guards.ts`) and no silent catch without a comment starting `ignore:` (rule 6); lint checks both (`eslint-rules/`), and that `event.currentTarget`, which is gone once the event is over, is not read in a callback or after an `await`. A read that failed is `UNKNOWN` (`unknownOnError` in `src/lib/unknown.ts`), never "not there"; a browser call on a tab or window that may be gone can go through `gone()` (`src/lib/background/browser-io.ts`), the one reason that needs no comment. An id from outside passes its check (`isListId`, `isDeviceId`) before it is used as an id: `ListId`, `DeviceId` and `PlaceId` are branded types only their checks and makers (`newListId`, `newDeviceId`, `placeIdOf`) produce; tests build theirs with `listId()`, `deviceId()`, `placeId()` from `src/lib/tree/test-tree.ts`. A key that may be any text is looked up on a plain object only with `own()`/`setOwn()` (`src/lib/guards.ts`), after `Object.hasOwn`, or in a `Map` (lint: `tab-bat/no-string-key-lookup`).
- **Settings:** defined in `src/lib/settings.ts`; when a setting is renamed in code, its storage key stays. A new setting is either device-only or belongs to a portable group with a validator.
- **Node fields:** a new field is decided explicitly. Every field is backed up and checked on import (`FIELDS` in `src/lib/tree/field-checks.ts`), unless it is device-only (`DEVICE_FIELDS` in `src/lib/tree/types.ts`, like the browser ids); the compiler rejects a field that is in neither; a field that should reach other devices is also added to `SHARED_FIELDS` (`src/lib/shared/crdt.ts`). A new field does not raise the backup version; a new node type or file section does.

## Tests

- `npx vitest run` for unit tests, `npm run coverage` for the same with the coverage floors per folder; small trees come from `src/lib/tree/test-tree.ts`. Use a fixed seed and an injected clock; prefer comparing whole tree states. The tests run as on no Mac, whatever the machine (`src/test/machine.ts`); a test of the Mac's keys mocks `isMac` of `@/lib/platform` (as `keyboard.test.ts` does).
- The background's handlers (browser events, the views' requests, undo) run in tests through `src/lib/background/test-background.ts`: the real queue, lists and database with fakes for the browser and the views.
- Components with behaviour (a question, an edit field, a keyboard path) have a `*.component.test.ts` next to them: `@testing-library/svelte` in happy-dom, with a real `TreeClient` behind a fake connection (`connectedView` in `src/test/view.ts`). What needs layout, real drag and drop or focus moving with Tab stays with the browser tests. ([0018](docs/decisions/0018-tests-tooling.md))
- Anything that merges, orders or syncs is tested through the shared harness `src/lib/test/nothing-lost.ts` (several devices with their own clocks, open windows and tabs, packs late, twice and out of order, a place that fails, a device removed and one back old, users editing while a round awaits); it asserts that the devices agree, that nothing is lost, neither an entry nor a change (a title, a name, the parent it was moved to), that no entry changed list and that no cursor claims a pack not taken in. A new sync feature adds what it does to the harness, so that every layer's test runs against it. `NOTHING_LOST=long npx vitest run` runs many more seeds.
- Undo, moves and the private windows are tested at random too: `src/lib/background/undo-random.test.ts` checks after every step that nothing private got out and nothing normal was lost. A failure names its seed; `UNDO_SEED=<seed>` repeats it, `NOTHING_LOST=long` runs many more.
- **Coverage:** a new or changed logic file has at least 90 % of lines and 80 % of branches covered; a changed file below that keeps its numbers in `coverage-baseline.json` and covers the lines it changes. A changed line counts where a statement or a branch starts on it; a line with neither (a comment, a type, the middle of an expression without a condition) is not asked for, so a change made only of such lines passes. `node scripts/check-coverage.mjs` checks this after `npm run coverage` (and `npm test` in `server/`). A guard that a fix adds has a test that fails when the guard is removed; try it, and for a critical or high finding put the guard into `scripts/guards.json`, which `npm run mutate` tries at each release (`npm run mutate -- --changed-since main` tries those whose file, tests or entry in `guards.json` a branch changed, after a change to a shared test helper those whose tests import it; the rules are in docs/RELEASING.md, "mutation spot check").
- A bug is fixed test first: write the test that shows it, see it fail for that very reason, then fix it. Where no test can show it, name what was tried by hand instead.
- A known bug not fixed yet is recorded as `it.fails` (unit) or `todo` (browser test) until it is fixed.
- `npm run test:browser` runs the browser tests in the headless test Chrome (`npm run browsers:install` first). Stub `system.display` (headless Chrome crashes otherwise); to put the service worker to sleep, use `ServiceWorker.stopWorker`. A smoke flow (`tests/browser/firefox.test.mjs`) and the flows of what runs only in Firefox (`tests/browser/firefox-*.test.mjs`, one file per topic, helpers in `firefox.mjs`) run in the headless test Firefox over WebDriver BiDi, with the Firefox build as a temporary add-on ([0018](docs/decisions/0018-tests-tooling.md)). What BiDi cannot do there: answer a permission prompt (`GRANT_WITHOUT_PROMPT` grants what a click asks for instead; a request still needs the click), click into Firefox's own interface (the menu of the tab strip and the sidebar are opened by a script in Firefox's own window, `inChrome`), or set the viewport of an extension page. Wait for what is observed (`waitFor`, which fails the test when its check does not hold in time; `soft` only where the caller looks at the result itself); a fixed `sleep` only where a test asserts that something does not happen, with a comment saying so.
- Test with real sizes when performance matters: about 450 windows and 6000 tabs. A test that measures time uses `withinBudget` or `expectInBudget` of `src/lib/test/large.ts` (a step over its budget is measured against the machine as it is at that moment, so a busy machine does not fail it and work that grew does) and sets its own test timeout (`LONG_TEST_MS`), far above the sum of its budgets.

## Texts and interface

- **Writing:** plain prose without machine-sounding patterns, every fact kept: [docs/WRITING.md](docs/WRITING.md).
- **Glossary:** one word per thing ([src/lib/i18n/GLOSSARY.md](src/lib/i18n/GLOSSARY.md)): tree, list, storage location, device, sync, backup, key, private window, private list. `terms.test.ts` rejects words marked as not to use.
- **Languages:** every user-facing text exists in every language the app offers (TypeScript checks this), written for each language, not translated word by word. A contribution in English is enough; the maintainers help with the rest. Texts with counts are functions of the count. In German, address the user informally ("du").
- **Wording:** say what an option does, not why it exists; say "browser", not "Chrome", unless it is Chrome only. "›" marks a submenu, "…" an entry that opens a dialog or asks for input.
- **Errors** go through `explainError` with a next step; raw error messages never reach the interface.
- **Questions** use the shared dialog (`confirmAction`, `chooseAction`, `askText` in `src/lib/ui/ask.svelte.ts`), never `confirm()`, `prompt()` or `alert()`. The button names the action as a verb, cancel is on the left, destructive actions are red with the focus on cancel. Destructive entries come last, after a separator. A "don't ask again" can be undone in the settings.
- **Menus:** the browser's right-click menu of web pages only for what is under the pointer (a link); what concerns the current tab or window goes into the popup of the toolbar button, what concerns an entry of the tree into its context menu. Fixed group order (open/show, arrange, properties, insert, copy, close/delete); keyboard support through `src/lib/ui/menu-keys.ts`.
- **Styles:** colours and spacing are CSS variables (`app.css`: `--space-*`, `--radius-*`, `--on-accent`, `--on-color-*`); buttons use `.btn`, `.btn-primary`, `.btn-danger`, `.btn-icon`. Motion uses `--motion` and respects "reduce motion".
- **Accessibility:** text contrast at least 4.5:1 and icons 3:1 in every theme (`contrast.test.ts`); hit targets at least 24×24 px; colour is never the only signal; icons with meaning have an `aria-label`; every dialog has `aria-labelledby`; status messages go to a live region; keyboard shortcuts are ignored while a button, select, link or menu has focus.
- **Shortcuts** are defined in `src/lib/shortcuts.ts`, which feeds the help and the settings.
- **Visual changes:** before and after screenshots, light and dark, in the pull request. Images in the settings and the store screenshots are generated from the real view (`npm run options-images`, `npm run screenshots`).

## Releases

See [docs/RELEASING.md](docs/RELEASING.md). What changed for users goes into [CHANGELOG.md](CHANGELOG.md), under `## Unreleased` until the release names it.

## Working with AI assistants

`CLAUDE.md` points AI assistants to these files. The same rules apply to people and AI: the principles and rules, the checklist, English in the repository, and naming in the pull request what was not checked.
