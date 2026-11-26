# Releasing

Every version bump goes through these steps, in this order. Versions before 1.0.0 count milestones as minor versions (0.47.0) and fixes as patch versions (0.47.3); 1.0.0 is the first version in the Chrome Web Store and on Firefox Add-ons.

## 1. Checks

All of them must pass:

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
npm run test:browser   # builds Chrome and Firefox, then runs tests/browser/*.test.mjs headless (about 4 minutes)
```

When the server changed:

```bash
cd server && npm test   # with the server's coverage floors
```

and set `version` in `server/package.json` (and its lockfile: `npm install --package-lock-only --ignore-scripts` in `server/`) to the release that changes it, so that a server can be told from an older one. Its changelog line starts with "The Tab-Bat server:" (or "Server:"); the server's tests fail when `server/package.json` is older than the newest version with such a line.

Last, the coverage of the files changed since the last release (it reads the reports of `npm run coverage` and of the server's tests):

```bash
node scripts/check-coverage.mjs --base <commit of the last release>
```

It fails when a new or changed file is below 90 % of lines or 80 % of branches, unless a changed file keeps its numbers in `coverage-baseline.json` and covers the lines it changes; when numbers rose, it asks for `--update-baseline` and a commit of the baseline.

For releases (not on every push; a few minutes), the mutation spot check:

```bash
npm run mutate         # each guard in scripts/guards.json removed or flipped once; the tests must fail
```

It changes one line at a time (a guard of the review findings or of a critical or high fix), runs the tests named for it and puts the file back; every mutation must be caught: a test fails one of its checks. A run in which tests only timed out, a test file could not be loaded or no report was written says nothing about the guard and counts as broken, not as caught. A survivor means no test would notice if that guard were removed: add the test, not an exception. Every closed critical or high finding has its guard line there: a fix of one adds it to `scripts/guards.json` (file, the line, what replaces it, the tests that must fail); `npm run mutate -- --only <id>` tries one.

Before a push, on the machine it leaves from (decision [0037](decisions/0037-publishing.md)):

```bash
npm run check:publish  # authors, personal terms, secrets and local-only files in what is not pushed yet
```

It needs the personal terms (own names, addresses, device names, own servers) in `local/publish-terms.txt`, one per line; the file is ignored by git. Put the addresses you must never commit with into it as well: the check also looks at the name and address of each commit's author and committer. The report names the commit, the file and the line, not what matched; `npm run check:publish -- --show` prints it, on your own machine only (CI ignores the flag, its log is as public as the repository).

In CI the same check runs as "Nothing private published", with the terms from the repository secret `TAB_BAT_PUBLISH_TERMS`. A pull request from a fork or from Dependabot gets no secrets: the terms are skipped there with a notice, and an address that is not a noreply address is a warning. The maintainers' own commits need the noreply address everywhere. Merge pull requests from outside on GitHub with "Squash and merge": GitHub is then the committer, and the contributor's address stays a warning on `main` as well ([0107](decisions/0107-the-publish-check-for-contributions.md)). If the Dependabot pull requests should be checked for the terms too, add the same secret under Settings → Secrets and variables → Dependabot.

## 2. Review the change against the checklist

Go through the checklist in [CONTRIBUTING.md](../CONTRIBUTING.md#checklist-for-changes) for everything in this release: interruptions, awaits, failures, deleting, lists, sinks, data from outside, other participants, browsers, tests and the coverage of the changed files, siblings of fixes, help and texts, store and website texts, records. Decide which changes are worth a line in the "what's new" notes for users.

The manifest (`data_collection_permissions` and the permissions in `wxt.config.ts`), the README, [PRIVACY.md](PRIVACY.md) and the stores' forms (Chrome Web Store privacy practices, Firefox Add-ons data declaration) say the same; a new permission or a new place that sends data updates all of them ([0061](decisions/0061-privacy-statement-and-data-declarations.md)). Compare "What is stored in the browser" in PRIVACY.md with what the code stores (`storage.defineItem` and the IndexedDB databases), and "What a storage location still sees" with the files the sync writes.

## 3. Version and lockfile

Bump `version` in `package.json`, then update the lockfile without touching `node_modules`:

```bash
npm install --package-lock-only --ignore-scripts
```

Add the version to [CHANGELOG.md](../CHANGELOG.md).

## 4. Local builds (optional)

For developers who run Tab-Bat from a local build in their everyday browser (see the README): both reload themselves after these commands.

```bash
npm run install:chrome
npm run install:firefox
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

One commit for the release, with the version in the message.

## 7. Stores

The packages for the Chrome Web Store and Firefox Add-ons are in `.output/` (`tab-bat-<version>-chrome.zip`, `-firefox.zip`, and `-sources.zip` for Firefox). The maintainer decides when a version goes to the stores and uploads it.

Notes for the reviewers of Firefox Add-ons, with the sources zip: "Build with Node 24 or newer: `npm ci`, then `npm run build:firefox`; the extension is in `.output/firefox-mv3`. No code is fetched or generated at run time." The sources zip holds only files git tracks; dotfiles like `.prettierrc.json` are left out, they are not needed to build.

Before an upload, check that the store's forms (data declarations, permission justifications, privacy policy link to [PRIVACY.md](PRIVACY.md)) match the manifest (see step 2).

## Before the repository goes public

Once, before the repository is switched to public (decision [0037](decisions/0037-publishing.md)): check the whole history, not only what is not pushed yet, with gitleaks installed (`npm run check:publish` says when it is not):

```bash
node scripts/check-publish.mjs --range HEAD
```

Then start again from one clean first commit while the repository is still private (0037), as the maintainer decided: the current files squashed into one commit, checked again with the full range, every file of the old main present (compare `git ls-files` before and after) and all checks green. Known now: an empty stray file named like a piece of a command line in the first commits, deleted later; the squash removes it. Tidy the GitHub issues in the same step (close what is done, merge duplicates, move what waits to "After launch").

Right after switching to public: turn on private vulnerability reporting (repository Settings → Advanced Security → "Private vulnerability reporting" → Enable), which `SECURITY.md` points to. GitHub offers it for public repositories only.

In the same settings (General → Pull Requests): allow only "Squash merging", for every pull request. A squash commit keeps the pull request's author as its author and their sign-off lines in its message, and GitHub makes it with the author's noreply address when they keep their address private; merge commits or rebases would carry a contributor's own commits onto `main`, where the publish check refuses addresses that are not noreply (decision 0107).

Dependencies: Dependabot opens pull requests once a week (`.github/dependabot.yml`: the packages of the extension and of the server, minor and patch versions grouped; the actions pinned in the workflow; the server's base image). It does not see the gitleaks image named in a `run:` line of `ci.yml`: update its tag and digest by hand, together.

Once the server image is published: pin the base image in `server/Dockerfile` (`FROM node:24-alpine`) to its digest (`node:24-alpine@sha256:…`), with the tag as a comment, so a build takes exactly the image that was checked.
