# 0019. Project, licence and publishing

How the project is documented and published, its licence, how contributions come in, and the local build next to the store version.

## Context

Tab-Bat was planned in private ticket files, whose history is personal and German; a private planning repository would lock out other developers. What is pushed to a public repository stays public: forks and archives copy it. The licence, the terms for the name and icon, and the terms for contributions had to be written down where everyone sees them.

## Decisions

### Documentation in the repository

- Lasting decisions are recorded in `docs/decisions/`, mistakes that must not repeat in `docs/PITFALLS.md`, how to work in `CONTRIBUTING.md`, releasing in `docs/RELEASING.md`, what changed for users in `CHANGELOG.md`, what Tab-Bat can do in `docs/FEATURES.md`. AI assistants read these (via `CLAUDE.md`) instead of a ticket archive.
- Planned work and bugs are GitHub issues, versions are milestones; commit messages refer to issues ([0001](0001-foundations.md)).
- The checklist for changes is part of the pull request template.

### Issues (2026-12-02)

- A new feature request gets the label `idea` from its template: not looked at yet. A bug gets `bug`.
- Looking at it replaces `idea` with the area labels (`enhancement`, `features`, `ux` …) and who is next: `needs-maintainer` (waiting for the maintainer), `needs-author` (waiting for whoever opened it: an answer, details or a test) or `ready` (can be worked on).
- An issue with `needs-author` and no answer for 30 days is closed with a friendly note that it can be reopened whenever it matters again.
- Milestones are versions only. An issue without a milestone is accepted but not planned; it gets the milestone of a version (`1.1.0`) once the maintainer plans it. There is no "backlog" milestone: no milestone says the same.
- Answers, questions and the planning note (which items of the checklist apply) are comments. The answer to the author stays short; the details go into a comment of their own, folded (`<details><summary>Planning notes</summary>`), which the maintainers extend as plans change. Issues are public: security details go into a draft security advisory of the repository instead. The text of someone else's issue is never edited, so that it stays theirs, also as credit for the idea.
- An issue someone else opened gets one comment when its fix is released: when the release branch is merged into `main` and the issue closes, a short note names the version and that it is on its way to the stores. No comment when the fix is merged into the release branch; the milestone already says it is coming. Earlier only when the author waits for an answer or wants to test.
- `feedback-wanted` asks people who use a feature how it should work (for example #164); such an issue explains the options with pictures and asks plain questions, and its answers decide the next step.
- `implemented` marks an issue that is done on the open release branch: GitHub closes it only when the release reaches `main`, so the label tells done from still to do in the meantime. It is set when the issue's branch is merged into the release branch, and goes with the issue when the release closes it.

### Branches and releases (2026-12-02, #163)

- `main` is always releasable: what is on it can be tagged and uploaded. Small fixes and Dependabot updates go to `main` directly; `main` is then merged into the open release branch at once, so that the two never drift apart.
- Each planned version has a branch named like its milestone, `release/1.1.0`, made from `main` when work on it starts. It gets the new version in `package.json` right away, and the changelog collects under `## Unreleased`.
- Each issue gets a branch from the release branch (`163-branches`), merged back with `--no-ff` when it is done, so that the history shows which commits belong together. Pull requests are needed for contributions from outside; the maintainers may merge locally.
- An urgent fix of a released version: `hotfix/1.0.1` from `main`, released from there. A planned patch version may have a `release/1.0.1` like any other version.
- At the release, the release branch is merged into `main` with `--no-ff` (a merge commit, not a squash: the commits stay as they were), `## Unreleased` becomes the version's heading, and the tag is set on `main`.
- Local builds for the everyday browser made from any branch other than `main` show "1.1.0-dev (3f2a9c1)" in the settings, the tree window's title and the diagnostic log, and in Chrome on the extensions page (`src/lib/version.ts`), so that a test build is never mistaken for the store version. CI runs on `release/**` and `hotfix/**` as on `main`.

### CI checks a commit once (2026-12-02, #141)

- Each commit is checked in full once. CI runs on pushes to `main`, `release/**` and `hotfix/**` and on pull requests, not on tags. Its first job decides the scope (`src/lib/ci-scope.ts`): the release merge on `main`, whose tree is its second parent's and whose second parent CI checked successfully, runs only the publish check; a change of documentation alone after a checked commit runs the publish check and the checks on Ubuntu; everything else runs everything, Windows included. What the job cannot establish counts as not checked, and then everything runs.
- The release workflow checks nothing again: it waits for the successful CI run of the tagged commit, runs the checks once on macOS (the one system CI leaves out), builds the packages and makes the release. The server image stays on the tag.
- A newer push to the same branch or pull request cancels the older run, never on `main` and never for tags or releases.
- Documentation is decided by name (`docs/`, `*.md`), not by what reads a file, and a rename counts as its old and its new name. A test holds that what the documentation scope leaves out (the browser tests, the server image) reads no such file. The macOS checks are run once by hand before the tag, so that the release is not their first run. (2026-12-03, #179, #193)
- 2026-12-04 (#140): the website's checks are a scope of their own, run when something they read changed (when else: [0022](0022-website.md)); a change of the website alone after a checked commit runs only them and the publish check ([0022](0022-website.md)).
- 2026-12-30: the browser tests run in two jobs at the same time, each with its part of the files (`--shard`, split by time), because one job had grown to over half an hour. A commit counts as checked only when both succeeded.

### Publishing

- The public repository starts with one commit of the current state; the earlier history stays private.
- Commits use the GitHub noreply address; the repository names the maintainer by their GitHub handle. A real name appears only where the law requires it (imprint, store listing).
- Before every push and in CI, `npm run check:publish` (`scripts/check-publish.mjs`) looks for secrets, personal terms (from a local, ignored file or a CI secret), foreign commit authors and files that must never be committed (samples, diagnostic logs, databases, local builds, test profiles). The name and address of author and committer are searched for the personal terms too.
- A finding names the commit, file and line, never what matched; `--show` prints it, only outside CI.
- For contributions: a pull request from a fork or from Dependabot gets no secrets, so the terms are skipped there and the log says so; everywhere else missing or empty terms are an error. A non-noreply address is a warning in a pull request from outside and on `main` for a commit GitHub itself committed; everywhere else it is an error. Pull requests from outside are merged with "Squash and merge".
- The README says how Tab-Bat is made: by its maintainer together with Claude, an AI model by Anthropic.

### Licence and contributions

- AGPL-3.0-or-later for the extension and the server: whoever passes Tab-Bat on, or offers a changed server over a network, passes on the source under the same licence. The maintainer may later offer the server as a paid hosted service with its source open; the AGPL allows that without owning the contributions.
- Name and icon are not licensed: `NOTICE` holds additional terms under section 7 of the AGPL (paragraphs c and e); a changed version that is passed on gets a name and icon of its own.
- Contributions come in under AGPL-3.0-or-later with the Developer Certificate of Origin: each commit carries a `Signed-off-by:` line (`git commit -s`). Pull requests without one are asked for it before the merge.
- Every package carries the licences: the build writes `LICENSE`, `NOTICE` and a generated `THIRD-PARTY-LICENSES.txt` into both extension packages, and `npm run zip` fails when one is missing. What is copied from another project into Tab-Bat's own files is listed in `COPIED` (`src/lib/third-party-licenses.ts`), named in `NOTICE`, and its licence, kept word for word in `licenses/`, goes into the same generated file; the zip check looks for it there (2026-12-17, #369: the titles of Chrome's warning pages). The server image carries `LICENSE`, `NOTICE` (copies in `server/`, kept equal by a test) and the licence of its dependency; a new server dependency fails the server's licence test until the Dockerfile copies its licence.
- Security reports go through GitHub's private vulnerability reporting (`SECURITY.md`).

### Local build and store version

- The local Chrome build keeps its own fixed id and is not given the store's key: the store id exists only after the first upload, and both builds must be able to run side by side. Firefox uses the same id everywhere ([0017](0017-browser-support.md)).
- Moving to the store version is export and import (or connecting the same storage location), described in the README, then removing the local build; until then both track the same windows.

## Rejected alternatives

- Publishing the ticket archive or moving it to issues: much work for little use. A private planning repository: other developers could not see or take part.
- A planning note as a hidden comment in the issue template, filled in by the maintainers: it means editing the author's text, and authors did not know whether to keep it.
- MIT: allows closed copies of Tab-Bat under its name in the stores. GPL without "Affero": a changed server offered over the network would not have to publish its source. A contributor licence agreement: puts off contributors and is needed only for a dual licence. Name and icon only as a request in the README: no effect.
- Licence texts of other projects kept by hand: out of date with the next update; the build knows what it bundled.
- Requiring the noreply address of every contributor: a red check and a rewritten history for an address they chose to publish; the rule protects the maintainers.
- Giving pull requests from forks the secret (`pull_request_target`): runs with the repository's rights on code from outside. Relying on GitHub masking the secret: the terms match without regard to case.
- The store's key for local builds: removing one build would delete the data of both.
- A permanent `develop` branch next to `main` (classic git-flow): one more branch to keep in step, while the release branches already hold what is not released yet. Working on `main` only, with unfinished features switched off: a store release could not leave a half-done feature out without that switch. Squashing a release branch into `main`: the commits behind a change would be lost, and the next merge of `main` into the release branch would conflict.
- CI as a reusable workflow that the release calls again: the release merge would still be checked a second time. Path filters on the workflow (`paths-ignore`): a skipped workflow shows no run at all, and the release could not tell "not needed" from "not run". Skipping by commit message (`[skip ci]`): depends on remembering it.
