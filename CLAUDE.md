# Tab-Bat

Open source browser extension (Chrome and Firefox) that manages windows and tabs as a tree, inspired by Tabs Outliner. Display name "Tab-Bat", technical name `tab-bat`. In conversations "TB" means Tab-Bat and "TO" Tabs Outliner.

## Read first

- [CONTRIBUTING.md](CONTRIBUTING.md): principles, how to work, the checklist for changes, code, tests, texts and interface.
- [docs/decisions/](docs/decisions/README.md): lasting decisions. Read the ones that touch the change before starting; one file per topic stating what holds now; a lasting decision amends its topic's file (dated, with the issue) and removes what it supersedes, a new file only for a new topic.
- [docs/PITFALLS.md](docs/PITFALLS.md): mistakes that already happened. Read the matching sections before changing sync, storage, private data or browser event handling.
- [docs/RELEASING.md](docs/RELEASING.md): checks and release steps.
- [docs/FEATURES.md](docs/FEATURES.md): what Tab-Bat can do.
- [docs/WRITING.md](docs/WRITING.md): how user-facing texts are written. Read it before writing or rewriting one.

## Principles

- No data loss: every change is saved at once; when in doubt keep an entry as saved instead of deleting it.
- Logic as pure, unit-tested functions, separate from the browser APIs.
- Private data stays private: what comes from private windows never reaches the database, sync or storage locations, backups, the diagnostic log, the page search or caches (favicons), unless the user explicitly asks for it. Every new place that stores or sends something checks this.

## Working rules

- Everything in the repository is English. Talk with the user in the language they use.
- Local files (builds, data, reviews, notes, scratch) go into the folders [local/README.md](local/README.md) names, never directly under `local/`.
- Planned work and bugs are GitHub issues; commit messages refer to them ("Fixes #12"). No internal ticket numbers in code, comments or commits.
- Go through the checklist in CONTRIBUTING.md for every change; say in the pull request or the final report what was not checked (for example Firefox, a real browser, screen readers).
- The seven rules under "Rules that follow" in CONTRIBUTING.md hold for every change; when one cannot be kept, stop and say so instead of working around it.
- Test only in the test browsers in `.browsers/` (headless where possible), never in the user's everyday browser.
- Versions: milestones are minor versions, fixes patch versions; 1.0.0 is the first store version. The maintainer decides releases to the stores.
