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
npm run check:pitfalls # new PITFALLS lines name their test, and the files exist
```

For larger changes, and always when browser events, the tracker or sync are involved:

```bash
npm run test:browser   # builds Chrome, then runs tests/browser/*.test.mjs headless (about 4 minutes)
```

When the server changed:

```bash
cd server && npm test   # with the server's coverage floors
```

and set `version` in `server/package.json` (and its lockfile) to the release that changes it, so that a server can be told from an older one.

Last, the coverage of the files changed since the last release (it reads the reports of `npm run coverage` and of the server's tests):

```bash
node scripts/check-coverage.mjs --base <commit of the last release>
```

It fails when a new or changed file is below 90 % of lines or 80 % of branches, unless a changed file keeps its numbers in `coverage-baseline.json` and covers the lines it changes; when numbers rose, it asks for `--update-baseline` and a commit of the baseline.

For releases (not on every push; a few minutes), the mutation spot check:

```bash
npm run mutate         # each guard in scripts/guards.json removed or flipped once; the tests must fail
```

It changes one line at a time (a guard of the review findings or of a critical or high fix), runs the tests named for it and puts the file back; every mutation must be caught. A survivor means no test would notice if that guard were removed: add the test, not an exception. A fix of a critical or high finding adds its guard line to `scripts/guards.json` (file, the line, what replaces it, the tests that must fail); `npm run mutate -- --only <id>` tries one.

## 2. Review the change against the checklist

Go through the checklist in [CONTRIBUTING.md](../CONTRIBUTING.md#checklist-for-changes) for everything in this release: interruptions, awaits, failures, deleting, lists, sinks, data from outside, other participants, browsers, tests and the coverage of the changed files, siblings of fixes, help and texts, store and website texts, records. Decide which changes are worth a line in the "what's new" notes for users.

The manifest (`data_collection_permissions` and the permissions in `wxt.config.ts`), the README, [PRIVACY.md](PRIVACY.md) and the stores' forms (Chrome Web Store privacy practices, Firefox Add-ons data declaration) say the same; a new permission or a new place that sends data updates all of them ([0061](decisions/0061-privacy-statement-and-data-declarations.md)).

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
git add -A
npm run zip
```

`git add -A` comes first: the Firefox step checks that the sources zip (for addons.mozilla.org) contains exactly the files git knows, and fails on files that are not added yet. Both steps check that the package carries `LICENSE`, `NOTICE` and `THIRD-PARTY-LICENSES.txt` (written by the build from what it bundled). The packages are in `.output/`.

## 6. Commit

One commit for the release, with the version in the message.

## 7. Stores

The packages for the Chrome Web Store and Firefox Add-ons are in `.output/` (`tab-bat-<version>-chrome.zip`, `-firefox.zip`, and `-sources.zip` for Firefox). The maintainer decides when a version goes to the stores and uploads it.
