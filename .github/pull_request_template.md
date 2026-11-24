## What and why

<!-- What changes for users, and why. Link the issue: "Fixes #12". -->

## Checklist

Tick what applies; for what does not, say why in one line. Details: CONTRIBUTING.md → "Checklist for changes".

- [ ] **Help** describes it (words from the glossary; English is enough, the maintainers help with other languages)
- [ ] **Info texts** fit: hints in the settings, tooltips, empty states, error messages, links to the help
- [ ] **Feature description** (`docs/FEATURES.md`) updated
- [ ] **Store and website texts, screenshots**: checked whether they need a change
- [ ] **Tests**: logic as pure functions with unit tests, including failures and limits; a browser test when browser events are involved
- [ ] **No data loss**: interruption, restart, sync, undo considered; a backup before anything that deletes
- [ ] **Private data**: nothing from private windows or private lists reaches the database, sync, backups, the diagnostic log, the page search, caches or the browser itself
- [ ] **Security**: addresses and data from outside (files, sync, server, drag and drop, paste) checked at the boundary (decision 0013); no new permission without need
- [ ] **Firefox** works too, or the limit is named
- [ ] **Decision record** added in `docs/decisions/` if this change makes or changes a lasting decision
- [ ] All checks pass (`docs/RELEASING.md`, step 1)
