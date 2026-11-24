# 0036. Public documentation instead of a private ticket archive

Status: accepted

## Context

Tab-Bat was planned in private ticket files. Their history is personal and German; a private planning repository would lock out other developers.

## Decision

- Lasting decisions are recorded here (`docs/decisions/`), mistakes that must not repeat in `docs/PITFALLS.md`, how to work in `CONTRIBUTING.md`, releasing in `docs/RELEASING.md`, what changed for users in `CHANGELOG.md`, what Tab-Bat can do in `docs/FEATURES.md`.
- Planned work and bugs are GitHub issues, versions are milestones. Commit messages refer to issues ("Fixes #12"); there are no ticket numbers.
- The checklist for changes is part of the pull request template.
- A change that makes a lasting decision adds a record here; a change of a decision adds a new record that supersedes the old one (see the README in this folder).

## Rejected alternatives

- Publishing the ticket archive or moving it to issues: much work for little use.
- A private planning repository: other developers could not see or take part.

## Consequences

- AI assistants read these files (via `CLAUDE.md`) instead of a ticket archive.
