# Releasing

Every version bump goes through these steps, in this order. Versions before 1.0.0 count milestones as minor versions (0.47.0) and fixes as patch versions (0.47.3); 1.0.0 is the first version in the Chrome Web Store and on Firefox Add-ons.

## Branches

A version is made on its release branch (`release/1.1.0`) and released from `main` ([0019](decisions/0019-project.md)):

- **Starting a version:** `git switch -c release/1.1.0 main`, set the version in `package.json` (step 3, without a changelog heading) and, for a milestone, add its entry to `src/lib/i18n/messages/news.ts` (`NOTHING_TO_SHOW` until a change adds news), push. Each issue then gets a branch from it (`git switch -c 163-branches release/1.1.0`) and goes back with `git merge --no-ff`; the issue then gets the label `implemented`. After each merged issue, `npm run install:chrome` and `install:firefox-dev` (step 4), so that the maintainer tests what is there.
- **A fix on `main`** (also a Dependabot update): afterwards `git switch release/1.1.0 && git merge main`. A conflict in `package.json` or the lockfile keeps the release branch's version.
- **Releasing:** steps 1 to 6 on the release branch, with `## Unreleased` renamed to the version and date in step 3. Then `git switch main && git merge --no-ff release/1.1.0`, push, and step 7 on `main`. The branch is deleted afterwards (`git branch -d`, `git push origin :release/1.1.0`). Issues opened by others that the release closes get a short comment with the version ([0019](decisions/0019-project.md)). Remove `implemented` from the issues it closed, and from an issue taken out of the version.
- **Taking an issue out of a version:** make the release branch again from `main` and bring back the issues that stay, in their order. An issue's own commits are those between the two parents of its merge commit in the old branch; an issue branch also holds the issues merged before it, so merging it whole would bring the removed one back. For each: `git switch -c <issue branch>` on the new release branch, `git cherry-pick <merge>^1..<merge>^2`, then `git merge --no-ff` into the new release branch as usual. Keep the old branch under another name until the new one is checked. Merge commits are not reverted: merging the issue again later would bring nothing back.
- **An urgent fix of a released version:** `hotfix/1.0.1` from `main`, all steps there, merged into `main` with `--no-ff`, then `main` into the open release branch.

## What CI runs

Each commit is checked in full once ([0019](decisions/0019-project.md)). The first job of `.github/workflows/ci.yml`, "Scope" (`scripts/ci-scope.mjs`, the rules in `src/lib/ci-scope.ts`), decides what a run checks and says why in a notice:

| Event                                                                                                                                                              | What runs                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Push to `release/**`, `hotfix/**`, a fix on `main`, a pull request (Dependabot too)                                                                                | Everything: the publish check, the checks on Ubuntu and Windows, the browser tests, the server image                        |
| The release merge on `main`: a merge commit with the tree of its second parent, and CI succeeded for a push of that parent                                         | Only the publish check; the other jobs show as skipped                                                                      |
| Only documentation changed since a commit CI succeeded for (files under `docs/` or `*.md`, not `CHANGELOG.md`, nothing under `.github/`), perhaps with the website | The publish check and the checks on Ubuntu (tests read FEATURES.md and the help); no Windows, browser tests or server image |
| Only the website changed since a commit CI succeeded for (files under `website/` but its Markdown and the files tests here read)                                   | The publish check and the website's checks                                                                                  |
| Tag `v*`                                                                                                                                                           | No CI run: `release.yml` (step 7) and `server-image.yml`                                                                    |

Documentation goes by name, not by what reads a file: a rename counts as its old and its new name (`git diff --no-renames`), so code moved into `docs/` is a change of code. `src/lib/ci-scope.test.ts` fails when the browser tests or the server image start to read a file under `docs/` or a Markdown file; then that file must leave the documentation rule, or the documentation scope must run what reads it.

Besides that, the job "Website" (format, `astro check`, build, glossary check and the image of `website/`) runs whenever CI has not succeeded for a push of the commit before (for a pull request, its base), so that a failed or cancelled website check is not left behind by the next push, and whenever something it reads changed: `website/`, a text of the extension it shows (the privacy policy, the news), the glossary and its exceptions, `src/lib/website-texts.ts` or a workflow ([0022](decisions/0022-website.md)); not for the release merge.

Whatever the job cannot find out (a new branch, a force push, a run still going, the GitHub API not answering) means everything runs; if the job itself fails, the other jobs still run everything. A newer push to the same branch or pull request cancels the run still going for the older one; never on `main`, so that the run of a release merge always finishes.

On each push to `main`, the job "Statistics" counts the project's numbers (`scripts/stats.mjs`, see [step 3](#3-version-and-lockfile)) from the reports the checks and the browser tests left, and keeps them as the run's artifact `stats` (90 days); it never fails the run, so it cannot hold up a release. Numbers of a job the scope left out are missing there (for the release merge: all tests and coverage); the release's own numbers come from step 3.

To see that a release ran once: in the Actions list, the release branch's last push has the full CI run; the release merge on `main` has a CI run with only "Scope", "Nothing private published" and "Statistics" (the notice of "Scope" names the run that checked the same files); the tag has only "Release" and "Server image", no CI run.

## 1. Checks

There are two ways to run the checks:

- **Targeted, for each change** (an issue branch before its merge, a fix): only what the change can have broken. About 2 to 3 minutes, plus the mutation spot check of the guards the change picks: with two workers about half a minute to a minute and a half to start (making the workers, and each running the picked guards' tests once without a change), then about 3 seconds per guard. A change to `test-background.ts` picks about 170 guards (about 10 minutes), a change to the check itself all of them (556 in December 2026: 28 minutes).
- **Full, before each review with Fable and at the release:** everything. About 37 minutes.

CI runs the full checks on each push ([What CI runs](#what-ci-runs)), but for the mutation spot check: that runs only here, for the guards a change touched and, in the full checks, for all.

### Targeted checks

```bash
npm run check:changed -- --since release/1.5.0   # the branch this one was made from
```

They look at the files changed since this branch left the given branch, including changes not committed yet. When no file changed, they stop with an error, because the ref is most likely wrong (the branch itself, or one already merged in); `--allow-empty` runs them anyway. They check the branch as it is: what was merged into the release branch meanwhile is not looked at together with it, and the table says so. So merge the release branch into the issue branch first when it moved, or check the merge commit before pushing it (`npm run check:changed -- --since HEAD^1`). They run:

- tsc, svelte-check, ESLint, Prettier, knip and the pitfalls, as in the full checks (under a minute).
- The unit tests that import a changed file, and the coverage check for the changed files (`check-coverage.mjs --only-changed`; the report goes to `.stats/coverage-changed`, so that `coverage/` is always a full run's). Vitest finds those tests by following the imports (`vitest related`). Every test that reads files instead of importing them (the scans of the source, such as "no view makes a backup of its own", and the checks of the documentation's links) runs for each change: imports do not lead to them, and together they take seconds. A change to texts in `src/lib/i18n/messages/` runs the tests of `src/lib/i18n/`, the tests that name the changed part (`t.help`, `messages/help`), and the unit and browser tests that contain one of the old texts word for word (a button's name); almost every module imports the texts, so following the imports would run every test. Any other file (documentation, a script, a workflow) runs the tests that name it. When the list of tests would not fit on one command line (a large merge), all unit tests run. All unit tests run when a shared test helper (`src/test/`, `src/lib/test/`, `test-*.ts`), Vitest's, TypeScript's or WXT's configuration or the packages changed.
- The coverage baseline, as strictly as CI on a release branch: a changed file whose numbers rose by more than a point above `coverage-baseline.json` fails, and so does another file of the baseline that these tests alone already raise above it. Where they reach a file of the baseline without all of its tests, only a full run can say; the table names those files after `NOT CHECKED`.
- The server's type check and tests when `server/`, the changelog, the licence files or `src/lib/test/` changed; the website's checks when something they read changed, as in CI (without `npm ci` in `website/` that is a failure, here and in the full checks).
- The mutation spot check for the guards the change touched (`--changed-since`, below): after a change to a shared test helper those whose tests import it; all of them when the mutation spot check itself, Vitest's configuration or the packages changed.
- Some browser tests: `firefox.test.mjs` and `tree-events.test.mjs` as a smoke run, each changed browser test, and the tests about a changed file. A test says what it is about in its head (`// covers: src/lib/background/unpin.ts, src/lib/sync/`: files, or folders ending in `/`); a Firefox test without such a line goes with its Chrome counterpart (`firefox-pinned-close` with `pinned-close`), and a test that says nothing is picked by its name (`sort-windows.ts` runs `sort-windows.test.mjs`). `changed-checks.test.ts` fails when no file of the extension picks a browser test, when a named path is gone, and when one file would run more than a fifth of them. None when nothing the extension is built from changed; all when a helper of the browser tests, `scripts/test-browser.mjs`, `scripts/quiet-browser.mjs`, the build's configuration or the packages changed. The browser tests run against the built extension, so imports are not followed: a change can break a browser test that is not picked.

What the targeted checks can miss: a browser test that is not picked, a test that checks a text put together from parts, a fall below a coverage floor of a folder, a guard that depends on a file its test only imports, and a guard whose test uses a changed shared test helper in a way neither its imports nor its name show (a path put together from parts). CI finds the first three, the full checks all of them.

The rules are in `src/lib/changed-checks.ts`. The output and the table at the end are the same as for the full checks; the table also names what was left out and why, and what the checks that passed did not look at (`NOT CHECKED: …`). `--skip` works here too, and `--plan` only says what would run.

Measured on an 8-core Windows machine: the change that added sorting in both directions (18 files: code, texts, guards, browser tests) took 3 minutes instead of 19 (then); a change of texts only 1.5 minutes; a change of the server only under a minute.

### Full checks

For a review with Fable and for a release, all of step 1 in one command:

```bash
npm run check:release   # about 37 minutes on an 8-core Windows machine (28 of them the mutation spot check)
```

It runs in phases, so that the heavy ones do not starve each other: the checks below that use about one core each at once (tsc, svelte-check, ESLint, Prettier, knip, the pitfalls, the server's type check and tests, and the website when `npm ci` ran in `website/`, which a change to something it reads needs; under a minute, was 2), then the coverage run with the coverage of the changed files (under a minute; the only run of the unit tests), the mutation spot check (28 minutes for 556 guards with two workers; 541 had taken 43 one after another) and the browser tests (7 minutes, was 15.5). Each check writes its output to `.stats/checks/<name>.log`, and a table at the end names the result and time of each; it exits with 1 when one failed, after running the rest. `--base <ref>` sets the base of the coverage check (default `main`, which a release branch left at the last release); `--skip mutation,browser` leaves phases out. On a `release/` or `hotfix/` branch the coverage check runs with `--strict-baseline` (below).

Or one by one (all must pass):

```bash
npm run coverage       # unit tests with the coverage floors
npx tsc --noEmit -p .
npm run check          # svelte-check
npm run lint           # ESLint, type-aware for src/
npm run format:check   # Prettier
npm run knip           # unused files, exports, dependencies
npm run check:pitfalls # new PITFALLS lines name their test; the files and the named tests exist
```

For larger changes, and always when browser events, the tracker or sync are involved:

```bash
npm run test:browser   # builds Chrome and Firefox, then runs tests/browser/*.test.mjs headless (about 7 minutes with 4 files at once on an 8-core machine; 15.5 one after another)
```

`scripts/test-browser.mjs` runs 4 files at once (CI one; `--concurrency <n>` sets it): each file starts its own test browsers with fresh profiles in the temp folder, its page servers on free ports, and copies the builds before it uses them, so files do not share anything they change. The test browsers look up no names and do no background networking (`scripts/quiet-browser.mjs`): a page at any name fails to load as an unknown one does, and what shall load comes from 127.0.0.1. The builds are made once before (also the "everyday" build `move-to-store.test.mjs` needs; no file builds while others run). The files that measure time against a budget carry the line `// test-browser: alone` and run alone afterwards (`src/lib/browser-tests.test.ts` fails when a file that checks a budget lacks it). A test that checks with a fixed wait that something does not happen is weaker under load (a slow event may land after the wait); CI stays at one file at a time. CI's run is the one that counts: a file that fails with four at once and passes alone has a wait too short for a loaded machine; its wait is fixed (on a sign, or a longer limit), the failure is not explained away. `--no-build` uses the builds in `.output/`; file names run only those files. The JUnit report `.stats/browser-tests.xml` holds all files, as before.

CI runs them in two jobs at the same time, "Browser tests (1/2)" and "Browser tests (2/2)", about 17 minutes each instead of over 30 for one; the run counts only when both succeeded. `--shard 1/2` runs one part (`--list` with it only names its files): every file is in exactly one, split by time after the table of the slow files in `src/lib/browser-tests.ts` (`SLOW_FILES`, times from CI's log). When the two jobs differ by minutes, bring the table up to date. A part writes its own report, `.stats/browser-tests.part-1-of-2.xml`; `scripts/stats.mjs` joins the parts and gives no number when one is missing.

When the server changed:

```bash
cd server && npm test   # with the server's coverage floors
```

When the website or a text it shows changed (`docs/PRIVACY*.md`, `src/lib/i18n/messages/news.ts`, the glossary):

```bash
cd website && npm ci && npm run verify && npm run glossary:check
```

and raise `version` in `server/package.json` (and its lockfile: `npm install --package-lock-only --ignore-scripts` in `server/`) by the server's own semantic version, independent of the extension's (decision 0012): a patch for fixes, a minor version for something new, a major version only when installations that worked with it stop working with it. Its changelog line names that version: "The Tab-Bat server 1.1.0: …". The server's tests fail when `server/package.json` is not the newest version such a line names, or when a line about the server names none.

Last, the coverage of the files changed since the last release (it reads the reports of `npm run coverage` and of the server's tests):

```bash
node scripts/check-coverage.mjs --base <commit of the last release>
```

It fails when a new or changed file is below 90 % of lines or 80 % of branches, unless a changed file keeps its numbers in `coverage-baseline.json` and covers the lines it changes; when numbers rose, it asks for `--update-baseline` and a commit of the baseline. With `--strict-baseline` a rise by more than one point fails, so that the baseline does not fall behind until the release; a smaller rise may be the difference between Windows and Linux (`BASELINE_SLACK`), which a baseline written on the other system could not take away, so it is only said.

CI runs it on every push to `release/**` and `hotfix/**` against `origin/main` and with `--strict-baseline`, so that the whole version is checked each time; on `main` and in pull requests it looks at the push or the pull request only. Run it by hand as above when a release is cut from other work.

CI and the release also run `npm audit --omit=dev` for the extension and for the server: CI fails from `moderate` up, the job "Checks (macos-latest)" of `release.yml` from `high` up, so that an advisory published since the last green CI run does not stop a tag for a moderate finding. When it fails at the tag for high or critical: the tag is pushed and no GitHub release exists; fix the package on `main` (or, if no fix exists, decide with a note in the issue), delete the tag and tag again (step 7).

The `overrides` in `package.json` (now `multimatch` → `minimatch`, for an advisory in the range `multimatch` asks for) are not maintained by Dependabot: `src/lib/overrides.test.ts` fails when the package's own range reaches the override's version; then remove the override and update the lockfile.

For releases (not on every push), the mutation spot check: all 556 guards took 28 minutes with two workers on an 8-core Windows machine, 1.5 of them to start (in December 2026; 541 guards had taken 43 minutes one after another, before the workers):

```bash
npm run mutate -- --report .stats/mutate.json   # each guard in scripts/guards.json removed or flipped once; the tests must fail
npm run mutate -- --changed-since main          # day to day: only the guards the changes since the branch left main touched
```

The mutations are made in copies of the tree, never in the working tree: workers in the temp folder, each a git worktree of `HEAD` with the changes not committed yet copied in and the packages linked (a `node_modules` of its own with a junction per package, so that Vite's caches stay apart). Each worker takes the next guard, changes its line, runs its tests and puts the line back; a guard's outcome depends on its own copy alone. `--workers <n>` (or `TAB_BAT_MUTATE_WORKERS`) sets how many run at once, 2 by default; it runs at below-normal priority. First each worker runs all guards' tests once at once without a change (each file on its own, as Vitest runs them; a guard whose files did not all pass there has them run again alone in that worker). At the end the workers are removed and git must show the same state as at the start; a worker left by a run that was stopped is removed by the next run. Stopping a run leaves the working tree as it was.

`--changed-since` takes the guards whose file or tests changed, and of a changed `scripts/guards.json` the entries that are new or differ, compared by id. After a change to a shared test helper (`src/test/`, `src/lib/test/`, `test-*.ts`) the guards whose tests depend on it: they import it, also through other files, or (tests and helpers) name its file, as a test that reads its data does; every guard when a setup file of Vitest depends on it, or when no file does (it may be read in a way the imports do not show). Every guard when the configuration the tests are built with (Vitest's, TypeScript's, WXT's, the packages) or the mutation spot check itself changed. A change to `test-background.ts` picks about a third of the guards (171 of 541 when measured; the times are under the targeted checks above). Other files the guarded file or its tests import are not followed, so a change there is only tried at the release.

It changes one line at a time (a guard of the review findings or of a critical or high fix), runs the tests named for it and puts the file back; every mutation must be caught: a test fails one of its checks. A run in which tests only timed out, a test file could not be loaded or no report was written says nothing about the guard and counts as broken, not as caught. A survivor means no test would notice if that guard were removed: add the test, not an exception. Every closed critical or high finding has its guard line there: a fix of one adds it to `scripts/guards.json` (file, the line, what replaces it, the tests that must fail); `npm run mutate -- --only <id>` tries one.

Before the tag, once the release branch has everything: the checks on macOS, which CI leaves out. Actions → "Release" → "Run workflow" on the release branch runs only the job "Checks (macos-latest)" (no packages, no release), so that the tag is not its first run. Fix what fails there before tagging.

Before a push, on the machine it leaves from (decision [0019](decisions/0019-project.md)):

```bash
npm run check:publish  # authors, personal terms, secrets and local-only files in what is not pushed yet
```

It needs the personal terms (own names, addresses, device names, own servers) in `local/publish-terms.txt`, one per line; the file is ignored by git. Put the addresses you must never commit with into it as well: the check also looks at the name and address of each commit's author and committer. The report names the commit, the file and the line, not what matched; `npm run check:publish -- --show` prints it, on your own machine only (CI ignores the flag, its log is as public as the repository).

In CI the same check runs as "Nothing private published", with the terms from the repository secret `TAB_BAT_PUBLISH_TERMS`. A pull request from a fork or from Dependabot gets no secrets: the terms are skipped there with a notice, and an address that is not a noreply address is a warning. The maintainers' own commits need the noreply address everywhere. Merge pull requests from outside on GitHub with "Squash and merge": GitHub is then the committer, and the contributor's address stays a warning on `main` as well ([0019](decisions/0019-project.md)). If the Dependabot pull requests should be checked for the terms too, add the same secret under Settings → Secrets and variables → Dependabot.

## 2. Review the change against the checklist

Go through the checklist in [CONTRIBUTING.md](../CONTRIBUTING.md#checklist-for-changes) for everything in this release: interruptions, awaits, failures, deleting, lists, sinks, data from outside, other participants, browsers, tests and the coverage of the changed files, siblings of fixes, help and texts, store and website texts, records.

What is new ([0020](decisions/0020-news.md)): for a milestone, check that every change users notice has its news in the milestone's entry in `src/lib/i18n/messages/news.ts` (each change adds it, like its changelog line; compare with `## Unreleased`), short, in English and German, with the part of the help; a milestone with nothing users notice says `NOTHING_TO_SHOW`. `src/lib/news.test.ts` fails when the milestone in `package.json` has no entry at all, so a new release branch adds one (step 3). Patch versions show nothing and need no news.

For every milestone (a new minor version), review the [decisions](decisions/README.md) changed since the last milestone (`git log <commit of the last milestone>.. -- docs/decisions`): merge a new file that belongs to an existing topic into that topic's file, remove content a later decision superseded, and keep the index in the README right (every topic file listed once, with its line).

The manifest (`data_collection_permissions` and the permissions in `wxt.config.ts`), the README, [PRIVACY.md](PRIVACY.md) with its German version [PRIVACY.de.md](PRIVACY.de.md) and the stores' forms (Chrome Web Store privacy practices, Firefox Add-ons data declaration) say the same; a new permission or a new place that sends data updates all of them ([0015](decisions/0015-permissions-privacy.md)). Compare "What is stored in the browser" in PRIVACY.md with what the code stores (`storage.defineItem` and the IndexedDB databases), and "What a storage location still sees" with the files the sync writes.

## 3. Version and lockfile

Bump `version` in `package.json` (for a release branch, already done when it was made), then update the lockfile without touching `node_modules`:

```bash
npm install --package-lock-only --ignore-scripts
```

In [CHANGELOG.md](../CHANGELOG.md), rename `## Unreleased` to the version and date (`## 1.1.0 – 2026-12-20`).

Then the release's statistics: its entry in `docs/stats/history.json` (one per version; the website's page "Statistics" shows them) and the README's line of key numbers:

```bash
npm run build                        # if the build is not from the last change
node scripts/stats.mjs --release
```

It reads the reports the checks of step 1 wrote: `npm run coverage` (`coverage/`, `.stats/vitest.json`), `npm test` in `server/`, `npm run test:browser` (`.stats/browser-tests.xml`), `npm run mutate -- --report .stats/mutate.json` and the build in `.output/`; it asks GitHub for the issues of the version's milestone, closed or still open (they close only with the merge into `main`), so first put into the milestone every issue the release fixes, and move what stays open to the next milestone or close what is done; it names those its commits close ("Fixes #12") that are not there, then run it again. It prints each report's age: run again what is older than the last change. A report that is not there, or a test run of only some files, stops it; `--allow-missing` records such numbers as missing instead. Running it again replaces the version's entry. The counting rules are in `src/lib/stats.ts`; releases from before the statistics were counted from their tags with `node scripts/stats-backfill.mjs <tags>`, which leaves missing what a tag cannot give.

## 4. Local builds (optional)

For developers who run Tab-Bat from a local build in their everyday browser (see the README): both reload themselves after these commands. Built from a branch other than `main`, they show "-dev" and the commit after the version.

```bash
npm run install:chrome
npm run install:firefox-dev
```

Browsers that run the released state from a folder of their own get it after the merge, on `main`:

```bash
npm run install:chrome-stable
```

## 5. Packages

```bash
git status --short     # look at what is not added yet ("??")
git add -u             # the changed files git knows
git add <new files>    # each new file that belongs to the release, by name
npm run zip
```

Adding comes first: the Firefox step checks that the sources zip (for addons.mozilla.org) contains exactly the files git knows, and fails on files that are not added yet. New files are added by name, not with `git add -A`, so that a stray local file is not staged by accident. Both steps check that the package carries `LICENSE`, `NOTICE` and `THIRD-PARTY-LICENSES.txt` (written by the build from what it bundled). The packages are in `.output/`.

## 6. Commit

One commit for the release, with the version in the message, on the release branch; then the release branch is merged into `main` with `--no-ff` (see [Branches](#branches)).

## 7. Tag and GitHub release

After the release commit is pushed to `main`:

```bash
git tag v<version>      # exactly the version of package.json, for example v1.0.0
git push origin v<version>
```

The tag starts `.github/workflows/release.yml`: it checks that the tag is `v` plus the version of `package.json` and that CHANGELOG.md has a section for it (`scripts/release-notes.mjs`), then waits for the CI run of the tagged commit (the release merge, see [What CI runs](#what-ci-runs)) and stops unless it succeeded; it checks nothing CI checked already. Then it runs the checks of step 1 on macOS (the one system CI leaves out, as CI runs them: without the browser tests and the mutation spot check), builds the packages with `npm run zip` (with the package and sources checks), and creates a GitHub release for the tag with the changelog section as its notes and the three zips attached. Versions before 1.0.0 are marked as pre-releases. Only that last job may write to the repository; it uploads to no store. Push `main` before the tag: without a CI run of the commit within ten minutes, the release stops. When CI failed for it: fix it on `main`, then delete the tag and tag again (below).

The tag also starts `.github/workflows/server-image.yml`: when the version in `server/package.json` is not published yet (the release changed the server, step 3), it builds the server image for amd64 and arm64, starts it once, pushes it to `ghcr.io/tab-bat/tab-bat-server` without a tag, signs it with a GitHub artifact attestation, and only then gives it the server's version as its tag. Then it moves the tags of the major and minor version (`1`, `1.0`) and `latest` to the newest version they cover; they never go back. A release that left the server alone builds nothing; it only checks that the version there is signed. A version is never pushed twice, and nothing is signed that the same run did not build (`src/lib/server-image.ts`, [decision 0012](decisions/0012-server.md)).

When the run of the server image fails:

- **In "Sign the build", or before it** (Sigstore answers 500 now and then): no version was published. "Re-run failed jobs" of the same run builds and signs again. Do not start a new run on `main` instead when `main` has moved on: it would publish the server as it is there.
- **In "Tag the version" or "Move the tags …":** "Re-run failed jobs" too. A version that has its tag is found signed, and only the other tags move.
- **In "Published already?" with "did not say whether":** the registry did not answer. Run it again later.
- **In "Published already?" with "could not be verified":** first run it again, as GitHub may not have answered. When the message still says that there is no attestation, something other than a finished run put that image there. Do not sign it by hand. Find out where it came from (the organization's Packages → `tab-bat-server`, the date and who published it; who holds a token with `packages: write`), delete that version there, and run it again.

To publish a server version of `main` before the next release: Actions → "Server image" → "Run workflow" on `main`. To publish that of a release whose run never finished: the same with the tag under "Use workflow from". A run builds only the commit it belongs to, because the signed provenance names that commit. It also runs the workflow as it was at that commit: never start it on a tag up to `v1.5.0`. Their workflow publishes a version before it signs it, and that of `v1.5.0` also signs what it finds.

The first push of the image creates the package; it may start private. Make it public once: the organization's Packages → `tab-bat-server` → Package settings → Change visibility → Public.

A tag pushed by mistake: delete the release on GitHub and the tag (`git push origin :refs/tags/v<version>`), fix, tag again.

## 8. Stores

The packages for the Chrome Web Store and Firefox Add-ons are attached to the GitHub release of the version (and in `.output/` after a local `npm run zip`): `tab-bat-<version>-chrome.zip`, `-firefox.zip`, and `-sources.zip` for Firefox. The maintainer decides when a version goes to the stores and uploads it by hand. The texts for the listings, the permission justifications, the data declarations, the notes for reviewers and the version notes are in [docs/store/](store/README.md). Before the tag, rewrite the version notes in `docs/store/firefox-en.md` and `firefox-de.md` ("Version notes") for this version, from its news and its changelog section: a few lines for a milestone, one line for a patch version.

Uploading stays manual for now. It can later be automated with a workflow started by hand (`workflow_dispatch`) that takes the zips of a release: the Chrome Web Store API for Chrome, `web-ext sign` (with the API keys of addons.mozilla.org as secrets) for Firefox.

Notes for the reviewers of Firefox Add-ons, with the sources zip: "Build with Node 26 or newer: `npm ci`, then `npm run build:firefox`; the extension is in `.output/firefox-mv3`. No code is fetched or generated at run time." The sources zip holds only files git tracks; dotfiles like `.prettierrc.json` are left out, they are not needed to build, and so is `CLAUDE.md`. Built from the sources zip alone in an empty folder, the result has the same files with the same content as the Firefox package (checked for 0.48.22).

Before an upload, check that the store's forms (data declarations, permission justifications, the privacy policy link) match the manifest (see step 2 and the checklist in [docs/store/README.md](store/README.md#what-must-match)).

The stores link to the website for the homepage (https://tab-bat.com/) and the privacy policy (https://tab-bat.com/en/privacy/, https://tab-bat.com/de/datenschutz/); the support link stays with the GitHub issues. The website (`website/`, [0022](decisions/0022-website.md)) shows [PRIVACY.md](PRIVACY.md) and [PRIVACY.de.md](PRIVACY.de.md) as they are in the newest release tag, and the news of each milestone from `news.ts` of that tag (so a milestone's news appear there with its deploy). So when either changed since the version last uploaded to a store, deploy the website first: the release merge on `main` started the workflow "Website", whose production job waits for approval (Actions → Website → Review deployments); approve it after the tag is pushed (step 7), right before the upload. It reads the texts from the newest tag when it starts. Check that the privacy pages show the new text, then upload to the stores: a store's reviewers and users must never find a privacy page older than the version they get. When the release did not start it (nothing the website shows changed) and the website should still name the new version: Actions → Website → Run workflow on `main` with "production".

Before the release, the test server shows the next version's texts: every push to the release branch that changes the website or a text it shows deploys QA by itself.

## Before the repository goes public

Once, before the repository is switched to public (decision [0019](decisions/0019-project.md)): check the whole history, not only what is not pushed yet, with gitleaks installed (`npm run check:publish` says when it is not):

```bash
node scripts/check-publish.mjs --range HEAD
```

Then start again from one clean first commit while the repository is still private (decision [0019](decisions/0019-project.md)), as the maintainer decided: the current files squashed into one commit, checked again with the full range, every file of the old main present (compare `git ls-files` before and after) and all checks green. Known now: an empty stray file named like a piece of a command line in the first commits, deleted later; the squash removes it. Tidy the GitHub issues in the same step (close what is done, merge duplicates, move what waits to "After launch").

Right after switching to public: turn on private vulnerability reporting (repository Settings → Advanced Security → "Private vulnerability reporting" → Enable), which `SECURITY.md` points to. GitHub offers it for public repositories only.

In the same settings (General → Pull Requests): allow only "Squash merging", for every pull request. A squash commit keeps the pull request's author as its author and their sign-off lines in its message, and GitHub makes it with the author's noreply address when they keep their address private; merge commits or rebases would carry a contributor's own commits onto `main`, where the publish check refuses addresses that are not noreply (decision 0019).

Dependencies: Dependabot opens pull requests once a week (`.github/dependabot.yml`: the packages of the extension, the server and the website, minor and patch versions grouped; the actions pinned in the workflows; the base images of the server and the website). It does not see the gitleaks image named in a `run:` line of `ci.yml`: update its tag and digest by hand, together.

The server's base image is pinned in `server/Dockerfile` by tag and digest (`node:26-alpine@sha256:…`), so that a build takes exactly the image that was checked; Dependabot proposes each new digest and each new tag.
