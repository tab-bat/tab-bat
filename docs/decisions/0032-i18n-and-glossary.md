# 0032. Own translation system and a glossary

Status: accepted

## Context

The app speaks several languages (today English and German). Browsers' own i18n works with fixed message files and the browser language only.

## Decision

- Texts live in `src/lib/i18n/messages/*.ts`, a block per language and area; TypeScript checks that every language is complete. Plurals are functions. Only the manifest's name, description and toolbar title use `public/_locales`.
- A language setting overrides the browser language. A browser language the app does not offer falls back to English; dates and numbers go through `Intl`.
- One word per thing (`src/lib/i18n/GLOSSARY.md`): for example "storage location", "device", "sync", "backup", "key", "list", "tree". A test rejects the words marked as not to use.
- User-facing errors go through `explainError` with a next step; raw error messages never reach the UI.

## Rejected alternatives

- The browser's i18n for all texts: no plurals, no language setting.

## Consequences

- New texts come in both languages and with the glossary's words.
