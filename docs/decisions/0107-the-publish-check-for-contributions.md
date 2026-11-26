# 0107. The publish check for contributions: no terms without the secret, the address a warning, nothing that matched in the log

Status: accepted; adds to [0037](0037-publishing.md)

## Context

The check of [0037](0037-publishing.md) was written for the maintainers' own pushes. In a public repository it also runs for pull requests of others, and there it failed for reasons a contributor cannot fix: GitHub passes no secrets to a pull request from a fork or from Dependabot, so the personal terms were missing and the check ended with an error; and every author address that is not a GitHub noreply address was refused. A hit printed the term (or the address) into the job's log, which is as public as the repository and stays when the commit is taken back.

## Decision

- **Without the secret, the terms are skipped, and the log says so.** The workflow tells the script when a run gets no secrets (a pull request from a fork or from Dependabot). Secrets, forbidden files and authors are still checked. Everywhere else (on a maintainer's machine, on pushes and pull requests of the repository itself) missing or empty terms stay an error: there the check has not run.
- **The terms are the maintainers' protection, and they cover who made a commit.** The name and address of author and committer are searched for the personal terms like the message and the changes. This is what keeps a maintainer's own name and private address out, whatever the other rules allow.
- **The noreply address is required of the maintainers, and recommended to contributors.** A contributor's address is theirs to choose, and the sign-off ([0060](0060-licence-notice-and-contributions.md)) names them anyway. Another address is a warning in a pull request from outside, and on `main` for a commit GitHub itself committed (the pull request merged there with "Squash and merge"). In every other commit it is an error, as before. CONTRIBUTING.md says how to commit with the noreply address.
- **The report says where, never what.** A finding names the commit, the file and the line ("a personal term matched"), not the term and not the address. `--show` prints what matched, only outside CI.

## Rejected alternatives

- Requiring the noreply address of everybody: the first thing a contributor meets is a red check and a rewritten history, for an address they chose to publish. The rule exists for the maintainers' privacy, not for theirs.
- No author check at all in pull requests from outside: the warning costs nothing and tells a contributor, before the merge, that their address is about to be public for good.
- Giving pull requests from forks the secret (`pull_request_target`): runs with the repository's rights on code from outside.
- Relying on GitHub masking the secret in logs: it masks the value as stored; the secret is a list, and the terms match without regard to case.

## Consequences

- A personal term of a maintainer in a pull request from outside is found only after the merge, on `main`. It is not theirs to know; the maintainer who reviews sees the change.
- Pull requests from outside are merged with "Squash and merge". A merge commit or a rebase brings the contributor's commits to `main` with them as committer, and an address that is not a noreply address then fails the check there.
- Whoever maintains keeps the addresses they must never commit with in their terms.
- Dependabot's pull requests are checked for the terms only if the secret is also set for Dependabot.
