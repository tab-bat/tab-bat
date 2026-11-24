# Releasing

Every version bump goes through these steps, in this order. Versions before 1.0.0 count milestones as minor versions (0.47.0) and fixes as patch versions (0.47.3); 1.0.0 is the first version in the Chrome Web Store and on Firefox Add-ons.

## 1. Checks

All of them must pass:

```bash
npx vitest run
npx tsc --noEmit -p .
npm run check          # svelte-check
npm run lint           # ESLint, type-aware for src/
npm run format:check   # Prettier
npm run knip           # unused files, exports, dependencies
```

For larger changes, and always when browser events, the tracker or sync are involved:

```bash
npm run test:browser   # builds Chrome, then runs tests/browser/*.test.mjs headless (about 4 minutes)
```

When the server changed:

```bash
cd server && npm test
```

and set `version` in `server/package.json` (and its lockfile) to the release that changes it, so that a server can be told from an older one.

## 2. Review the change against the checklist

Go through the checklist in [CONTRIBUTING.md](../CONTRIBUTING.md#checklist-for-changes) for everything in this release: help, info texts, feature description, store and website texts, tests, data loss, private data, security, Firefox. Decide which changes are worth a line in the "what's new" notes for users.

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

`git add -A` comes first: the Firefox step checks that the sources zip (for addons.mozilla.org) contains exactly the files git knows, and fails on files that are not added yet. The packages are in `.output/`.

## 6. Commit

One commit for the release, with the version in the message.

## 7. Stores

The packages for the Chrome Web Store and Firefox Add-ons are in `.output/` (`tab-bat-<version>-chrome.zip`, `-firefox.zip`, and `-sources.zip` for Firefox). The maintainer decides when a version goes to the stores and uploads it.
