# 0001. English in the repository, other languages as translations

Status: accepted

## Context

Tab-Bat started as a one-person project with German tickets and commit messages. It is going to be public, and other developers should find their way without knowing German.

## Decision

- Everything in the repository is English: code, names, comments, tests and test data, script and server output, documentation, commit messages.
- Other languages exist only as translations of the app: their parts of `src/lib/i18n/messages/*` and `public/_locales/`, tests that check texts in those languages, and their terms in the glossary. Today that is German.
- English is the source language of the app's texts; a contribution in English is enough. How further languages come in (who translates, how complete they must be) is decided when the first one is offered.
- Code does not refer to tickets or issue numbers to explain itself; a comment says why, or points to a decision record.

## Rejected alternatives

- A CI check that rejects text in other languages: not worth it. The rule is written down here and in `CONTRIBUTING.md`, for people and AI assistants alike.

## Consequences

- Reviews and contributions can be read by anyone.
- When in doubt whether a text is a translation or repository text: if users see it in the app, it belongs to `src/lib/i18n/messages` in both languages; everything else is English only.
