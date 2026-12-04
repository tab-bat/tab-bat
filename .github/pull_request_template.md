## What and why

<!-- What changes for users, and why. Link the issue: "Fixes #12". Each commit is signed off (`git commit -s`, see CONTRIBUTING.md → "Licence of contributions"). -->

## Checklist

Each item is a question; for "no" or "does not apply", say why in one line. Details: CONTRIBUTING.md → "Checklist for changes" and "Rules that follow".

**Data and privacy**

- [ ] 1. **Stops in between:** if the background stops, or a write fails, between any two writes of this change, is nothing lost and no marker ahead of its work? (rule 2)
- [ ] 2. **Meanwhile:** does everything decided after an `await` look at the state again, and is shared state changed by an edit, not written back? (rule 1)
- [ ] 3. **Unknown is not gone:** does every error, timeout and missing answer keep things as they are, and does one failing list or location leave the others running? (rules 3, 6)
- [ ] 4. **Deleting:** does everything this change deletes, forgets or prunes have an undo step or a backup that is stored before it, and does it skip what the user chose to keep?
- [ ] 5. **Lists:** can an entry change its list through this change only by the confirmed move, also on undo, repair, import, sync and when something fails? (rule 5)
- [ ] 6. **Sinks:** does nothing private reach the database, sync, backups, the diagnostic log, the search, caches, file names, notices or the browser itself, and is every new sink in the sink test?

**Outside and platform**

- [ ] 7. **Outside:** is everything from a file, a storage location, the server, another device, a message, an address or older stored data checked at the boundary for type, id, size, depth and time, with its names looked up only among own properties? No new permission without need? (rule 4, decision 0015)
- [ ] 8. **Other participants:** can someone who holds only the storage key, or one faulty device, at most add to what others have, never delete, expose or block it?
- [ ] 9. **Browser:** is it right when the event wakes the background, in a private window, and in Firefox, or is the limit named? Was what the browser really does checked in the test browser?

**Tests**

- [ ] 10. **Tests:** logic outside the glue, with tests for failures and limits; each guard has a test that fails when the guard is removed (tried); a browser test when browser events, restarts or sync are involved; `npm run coverage` passes
- [ ] 11. **Siblings:** for a fix: the other paths to the same state and the other places with the same check were searched (name them below)

**Texts and records**

- [ ] 12. **Help and texts:** help, hints, error messages (with a next step) and `docs/FEATURES.md` describe the change, with words from the glossary (English is enough, the maintainers help with other languages)
- [ ] 13. **Outside texts:** store texts, the website (`website/`, changed in the same change), the store's data declarations, the privacy policy (`docs/PRIVACY.md` and its German version `docs/PRIVACY.de.md`, which change together), the README and the screenshots checked
- [ ] 14. **Records:** a lasting decision recorded in its topic's file in `docs/decisions/`, a PITFALLS line with its test for a bug that teaches something general, a line in the changelog, and for a change users notice its news in `src/lib/i18n/messages/news.ts`

- [ ] All checks pass (`docs/RELEASING.md`, step 1)

## What was not checked

<!-- For example Firefox, a real browser, screen readers. -->
