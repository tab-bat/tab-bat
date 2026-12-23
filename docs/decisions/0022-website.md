# 0022. The website

The website https://tab-bat.com (tab-bat.de forwards there), in `website/`: where it lives, which texts of the extension it shows and from which commit, how it is checked and deployed, and how the legal notice reaches it without entering the repository.

## Context

The website lived in a private repository of its own and followed this one through scripts (a primer with a check that reported changes, a sync that copied the privacy policy and the screenshots, a copy of the glossary's exceptions) and through the maintainer passing messages between two sessions. A change of the extension could not update its website in the same change, and the website's privacy page, which the store listings link to, depended on someone remembering to sync it. The legal notice (Impressum) needs the maintainer's name and address, which must never be in a public repository, its history or its logs.

## Decisions

### In this repository (2026-12-04, #140)

- The website is `website/`, next to `server/`: a static Astro site served by nginx from a Docker image, with its own `package.json`, lockfile and checks (format, `astro check`, build, its glossary check). Its working rules are in [website/README.md](../../website/README.md).
- The extension's tools leave it out (Prettier, ESLint, knip, `tsc` and svelte-check, Vitest), and so do the Firefox sources zip (`excludeSources` in `wxt.config.ts`, `sourcesZipProblems` in `src/lib/publish-check.ts`, with a test) and the extension packages.
- It falls under the repository's AGPL-3.0-or-later like everything else, with no notice of its own; name and icon stay protected by [NOTICE](../../NOTICE).
- The CI's "Scope" job ([0019](0019-project.md)) decides whether the website's checks run: when something they read changed (`website/`, a text it shows, the glossary and its exceptions, `src/lib/website-texts.ts`, the workflows), when the changes are not known, or (2026-12-23) when CI has not succeeded for a push of the commit before (the push's previous tip, a pull request's base), so that a failed or cancelled website check is not left behind by a later push that changes nothing of it; not for the release merge. A change of the website alone (not its Markdown, and not the files tests of the extension read, `WEBSITE_FILES_TESTED_HERE` in `src/lib/ci-scope.ts`) runs only the website's checks and the publish check; a test holds that the checks it skips read nothing else under `website/`.
- The screenshots are taken by the extension's `npm run screenshots:website`, which writes them straight into `website/src/assets/screenshots/`; they are committed with the change that needed them.

### Texts from the extension

- The website shows the extension's own texts instead of copies: `npm run texts` in `website/` (`website/scripts/texts.mjs`, the list and rules in `src/lib/website-texts.ts`) writes them into the website's sources, which git ignores, before every build. Today these are `docs/PRIVACY.md`, `docs/PRIVACY.de.md` and the news of each milestone (`src/lib/i18n/messages/news.ts`); a page that shows another text of the extension (FEATURES.md, the help, the changelog) adds it to that list.
- 2026-12-04 (#200): the page "What is new" shows the news of every milestone from `news.ts`, run at the same commit as the other texts and written as JSON (`WEBSITE_NEWS`, `websiteNews`): so news appear on the website when their version is released, never from `main` before. All browsers' news on one page, those of one browser marked; links go to the features page's sections, since the website has no help.
- Which commit: a production build reads them from the newest release tag (`v*`), never from `main`: `main` is releasable, not released, and a fix there already changes FEATURES.md; a deploy for a typo of the website must not describe features no store offers yet. A QA build reads them from its own branch (the next version's texts). A local build and the CI's checks read the working tree. The website's own pages always come from the commit that is built.
- The glossary check reads the glossary and its exceptions (`src/lib/i18n/glossary-exceptions.json`, shared with `terms.test.ts`, #139) from the working tree: a newer glossary only makes words stricter. The website keeps its own exceptions only for what occurs on the website alone.
- The privacy policy has one current version on the website, no versioned copies: new processing only comes with features users switch on themselves, so the current policy covers older versions too.

### Deploying (2026-12-02, #163; 2026-12-04)

- `.github/workflows/website.yml` builds the image, pushes it to `ghcr.io/tab-bat/tab-bat.com` (public: it holds only what the website shows anyway) and calls the Dockhand webhook when the environment has `DOCKHAND_WEBHOOK_URL` and `DOCKHAND_WEBHOOK_SECRET`.
- **QA** (the test server, GitHub environment `qa`): on a push to a release branch (`release/**`) that changes the website or a text it shows, and by hand from any branch, so that a website branch between milestones can be looked at too. Image tags `qa` and `sha-<commit>`.
- **Production** (environment `production`, with the maintainer as required reviewer): from `main` only, on a push that changes the same, or by hand. Every deploy waits for the approval click: at once for a fix of the website; for a release right before the store upload ([RELEASING](../RELEASING.md), step 8), so that a store's reviewers and users never find a privacy page older than the version they get. Firefox publishes within minutes anyway; on Chrome the website may describe the version a few hours early. The job reads the release tag when it starts, after the approval, so it takes the tag of the release. Image tags `latest` and `sha-<commit>`; a rollback deploys an earlier `sha-…` tag.
- The website has **no version number**: nobody installs or builds on it, so a number carries no contract. Coupled to the extension it would mislead (a typo fix named "1.1.0"); an independent one would be upkeep nobody reads. `website/package.json` has no `version`, and there is no changelog of its own: the history of `website/` is enough.

### The legal notice

- Name, street, city and email (`IMPRINT_NAME`, `IMPRINT_STREET`, `IMPRINT_CITY`, `IMPRINT_EMAIL`) are secrets of the environments `qa` and `production`, not of the repository, so that only the deploy jobs can read them. They reach the build only as Docker build secrets (`RUN --mount=type=secret`), never as a build argument, a file or a line of a log: build arguments are written to the Actions log and into the image's history. A hash of the values is a build argument, so that a changed legal notice misses the build cache.
- A production build fails without them (`REQUIRE_IMPRINT=true`); elsewhere the page shows a placeholder. Pull requests, from forks too, build the website and its image without any secret.
- The deploy builds without GitHub's build cache: the build stage holds the legal notice, and the caches of the repository can be read by the runs of its pull requests.
- Locally they come from `website/.env`, which git ignores; `website/.env.example` has the names only.

## Rejected alternatives

- Keeping the website in a repository of its own with the primer, its check and the sync: two sessions, a message passed by hand for every change, and a privacy page that lags behind until someone syncs it.
- Copies of the extension's texts committed in `website/`: they go stale and need a check of their own; reading them at build time needs neither.
- The texts from `main` for production: `main` holds what is releasable, not what the stores have.
- Deploying production only after the stores approved the version: conflicts with the rule that the privacy pages are live before an upload.
- A version number for the website, coupled to the extension's or its own: see above.
- The legal notice as repository variables or build arguments: plain text in the Actions log and in the image's history. As repository secrets: every workflow of the repository could read them, not only the deploy.
- Path filters on CI for the website: a skipped workflow shows no run, and the scope job already decides what runs ([0019](0019-project.md)).
