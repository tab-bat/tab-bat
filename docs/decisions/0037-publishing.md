# 0037. Publishing: one clean first commit, a handle, a check before every push

Status: accepted

## Context

What is pushed to a public repository stays public: forks and archives copy it.

## Decision

- The public repository starts with one commit of the current state; the earlier history stays private.
- Commits use the GitHub noreply address; the repository names the maintainer by their GitHub handle. A real name appears only where the law requires it (imprint, store listing).
- Before every push and in CI, a check (`npm run check:publish`, introduced with the first push) looks for secrets, personal terms (from a local, ignored file), foreign commit authors and files that must never be committed (samples, diagnostic logs, databases, local builds, test profiles).
- The README says how Tab-Bat is made: by its maintainer together with Claude, an AI model by Anthropic.

## Consequences

- Personal data in the repository would be permanent; the check runs before anything leaves the machine.
