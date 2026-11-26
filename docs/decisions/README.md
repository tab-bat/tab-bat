# Decisions

Lasting decisions about Tab-Bat, one file each: the context, the decision, what was rejected and what follows from it. Read the ones that touch your change before you start; when a change makes or changes a lasting decision, add or update a record (copy the structure of an existing one, next free number). Numbers are not reused; a gap in the numbers is a number that was given to work that needed no record in the end, not a record that was deleted. Records are not rewritten when a decision changes: a new record replaces it, and the old one keeps its file with the status "superseded by NNNN" and a link. Corrections and additions that do not change the decision (a clearer sentence, a new example) may be made in place. Lists that grow with the code (node types, shortcuts, settings) belong in the code and in `docs/FEATURES.md`, not in a record. Records may point to each other in both directions.

| ---- | --------------------------------------------------------------------------------------------------------------------------------------------                            |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0001 | [English in the repository, other languages as translations](0001-english-in-the-repository.md)                                                                         |
| 0001 | [English in the repository, other languages as translations](0001-english-in-the-repository.md)                                                                         |
| 0002 | [Pure logic, thin browser glue](0002-pure-logic-thin-browser-glue.md)                                                                                                   |
| 0002 | [Pure logic, thin browser glue](0002-pure-logic-thin-browser-glue.md)                                                                                                   |
| 0003 | [Keep when in doubt: no data loss](0003-keep-when-in-doubt.md)                                                                                                          |
| 0003 | [Keep when in doubt: no data loss](0003-keep-when-in-doubt.md)                                                                                                          |
| 0004 | [Private data stays private](0004-private-data-stays-private.md)                                                                                                        |
| 0004 | [Private data stays private](0004-private-data-stays-private.md)                                                                                                        |
| 0005 | [Stable node ids; open and saved are derived](0005-stable-node-ids.md)                                                                                                  |
| 0005 | [Stable node ids; open and saved are derived](0005-stable-node-ids.md)                                                                                                  |
| 0006 | [Tree model: windows on top, lists per entry, sections as separators](0006-tree-model.md)                                                                               |
| 0006 | [Tree model: windows on top, lists per entry, sections as separators](0006-tree-model.md)                                                                               |
| 0007 | [Closing, saving and the archive](0007-closing-saving-archive.md)                                                                                                       |
| 0007 | [Closing, saving and the archive](0007-closing-saving-archive.md)                                                                                                       |
| 0008 | [Recognizing windows after a restart and on waking](0008-recognizing-windows.md)                                                                                        |
| 0008 | [Recognizing windows after a restart and on waking](0008-recognizing-windows.md)                                                                                        |
| 0009 | [The browser decides the order of open tabs; groups both ways](0009-browser-order-and-groups.md)                                                                        |
| 0009 | [The browser decides the order of open tabs; groups both ways](0009-browser-order-and-groups.md)                                                                        |
| 0010 | [Undo and redo](0010-undo-redo.md)                                                                                                                                      |
| 0010 | [Undo and redo](0010-undo-redo.md)                                                                                                                                      |
| 0011 | [Automatic backups](0011-automatic-backups.md)                                                                                                                          |
| 0011 | [Automatic backups](0011-automatic-backups.md)                                                                                                                          |
| 0012 | [Backup format and import: only add, check first, all or nothing](0012-backup-format-and-import.md)                                                                     |
| 0012 | [Backup format and import: only add, check first, all or nothing](0012-backup-format-and-import.md)                                                                     |
| 0013 | [Data from outside is checked at the boundary](0013-data-from-outside.md)                                                                                               |
| 0013 | [Data from outside is checked at the boundary](0013-data-from-outside.md)                                                                                               |
| 0014 | [Storage locations instead of a service, end-to-end encrypted](0014-storage-locations.md)                                                                               |
| 0014 | [Storage locations instead of a service, end-to-end encrypted](0014-storage-locations.md)                                                                               |
| 0015 | [Lists instead of computers and rooms](0015-lists.md)                                                                                                                   |
| 0015 | [Lists instead of computers and rooms](0015-lists.md)                                                                                                                   |
| 0016 | [Each device writes its own event log; merged with hybrid logical clocks](0016-event-log-hlc.md)                                                                        |
| 0016 | [Each device writes its own event log; merged with hybrid logical clocks](0016-event-log-hlc.md)                                                                        |
| 0017 | [Packs, cursors and errors per storage location](0017-packs-cursors-errors.md)                                                                                          |
| 0017 | [Packs, cursors and errors per storage location](0017-packs-cursors-errors.md)                                                                                          |
| 0018 | [Snapshots and pruning](0018-snapshots-pruning.md)                                                                                                                      |
| 0018 | [Snapshots and pruning](0018-snapshots-pruning.md)                                                                                                                      |
| 0019 | [Ciphertexts are bound to their context](0019-ciphertexts-bound-to-context.md)                                                                                          |
| 0019 | [Ciphertexts are bound to their context](0019-ciphertexts-bound-to-context.md)                                                                                          |
| 0020 | [Private lists with their own key](0020-private-lists.md)                                                                                                               |
| 0020 | [Private lists with their own key](0020-private-lists.md)                                                                                                               |
| 0021 | [Private windows: a list in memory; crossing only by a confirmed move](0021-private-windows.md)                                                                         |
| 0021 | [Private windows: a list in memory; crossing only by a confirmed move](0021-private-windows.md)                                                                         |
| 0022 | [Joining with commitment and a comparison code](0022-joining-with-comparison-code.md)                                                                                   |
| 0022 | [Joining with commitment and a comparison code](0022-joining-with-comparison-code.md)                                                                                   |
| 0023 | [Deleting lists safely](0023-deleting-lists-safely.md)                                                                                                                  |
| 0023 | [Deleting lists safely](0023-deleting-lists-safely.md)                                                                                                                  |
| 0024 | [Devices: identity, notes and removing them](0024-devices.md)                                                                                                           |
| 0024 | [Devices: identity, notes and removing them](0024-devices.md)                                                                                                           |
| 0025 | [The Tab-Bat server: an encrypted mailbox with one token](0025-tab-bat-server.md)                                                                                       |
| 0025 | [The Tab-Bat server: an encrypted mailbox with one token](0025-tab-bat-server.md)                                                                                       |
| 0026 | [Settings: watched in storage, portable without secrets](0026-settings.md)                                                                                              |
| 0026 | [Settings: watched in storage, portable without secrets](0026-settings.md)                                                                                              |
| 0027 | [The diagnostic log: identifiers only](0027-diagnostic-log.md)                                                                                                          |
| 0027 | [The diagnostic log: identifiers only](0027-diagnostic-log.md)                                                                                                          |
| 0028 | [Search: local, no AI; the address bar leaves private entries out](0028-search.md)                                                                                      |
| 0028 | [Search: local, no AI; the address bar leaves private entries out](0028-search.md)                                                                                      |
| 0029 | [Permissions: only what is needed, optional ones at the moment of use](0029-permissions.md)                                                                             |
| 0029 | [Permissions: only what is needed, optional ones at the moment of use](0029-permissions.md)                                                                             |
| 0030 | [One tree window; a side panel for the current window](0030-tree-window-side-panel-docking.md)                                                                          |
| 0030 | [One tree window; a side panel for the current window](0030-tree-window-side-panel-docking.md)                                                                          |
| 0031 | [Interaction defaults](0031-interaction-defaults.md)                                                                                                                    |
| 0031 | [Interaction defaults](0031-interaction-defaults.md)                                                                                                                    |
| 0032 | [Own translation system and a glossary](0032-i18n-and-glossary.md)                                                                                                      |
| 0032 | [Own translation system and a glossary](0032-i18n-and-glossary.md)                                                                                                      |
| 0033 | [Chrome and Firefox, from one code base](0033-browser-support.md)                                                                                                       |
| 0033 | [Chrome and Firefox, from one code base](0033-browser-support.md)                                                                                                       |
| 0034 | [Test layers and tooling](0034-tests-and-tooling.md)                                                                                                                    |
| 0034 | [Test layers and tooling](0034-tests-and-tooling.md)                                                                                                                    |
| 0035 | [The local build and the store version have different ids](0035-local-build-and-store-ids.md)                                                                           |
| 0035 | [The local build and the store version have different ids](0035-local-build-and-store-ids.md)                                                                           |
| 0036 | [Public documentation instead of a private ticket archive](0036-public-documentation.md)                                                                                |
| 0036 | [Public documentation instead of a private ticket archive](0036-public-documentation.md)                                                                                |
| 0037 | [Publishing: one clean first commit, a handle, a check before every push](0037-publishing.md)                                                                           |
| 0037 | [Publishing: one clean first commit, a handle, a check before every push](0037-publishing.md)                                                                           |
| 0038 | [A copy taken along when leaving a private list](0038-copy-when-leaving-a-private-list.md)                                                                              |
| 0038 | [A copy taken along when leaving a private list](0038-copy-when-leaving-a-private-list.md)                                                                              |
| 0039 | [No pack is passed over: waiting without exceptions, a bounded fallback](0039-no-pack-passed-over.md)                                                                   |
| 0039 | [No pack is passed over; a bounded fallback](0039-no-pack-passed-over.md)                                                                                               |
| 0040 | [Backup fields: checked per kind of node, held to the types](0040-backup-fields.md)                                                                                     |
| 0040 | [Backup fields: one checked list per kind of node, held to the types](0040-backup-fields.md)                                                                            |
| 0041 | [Tidying up waits for the devices that read the list](0041-tidying-up-waits-for-readers.md)                                                                             |
| 0041 | [Tidying up waits for the devices that read the list](0041-tidying-up-waits-for-readers.md)                                                                             |
| 0042 | [A removed device leaves a mark in place of its note](0042-removed-device-leaves-a-mark.md)                                                                             |
| 0042 | [A removed device leaves a mark in place of its note](0042-removed-device-leaves-a-mark.md)                                                                             |
| 0043 | [Only a few of the browser's own pages open by themselves](0043-few-browser-pages-open-by-themselves.md)                                                                |
| 0043 | [Only a few of the browser's own pages open by themselves](0043-few-browser-pages-open-by-themselves.md)                                                                |
| 0044 | [The Tab-Bat server follows a new key like the other storage locations](0044-server-follows-a-new-key.md)                                                               |
| 0044 | [The Tab-Bat server follows a new key like the other storage locations](0044-server-follows-a-new-key.md)                                                               |
| 0045 | [Both sides confirm the comparison code](0045-both-sides-confirm-the-comparison-code.md)                                                                                |
| 0045 | [Both sides confirm the comparison code](0045-both-sides-confirm-the-comparison-code.md)                                                                                |
| 0046 | [Private windows get only web pages; private lists open only privately](0046-private-windows-get-only-web-pages.md)                                                     |
| 0046 | [Private windows get only web pages; private lists open only privately](0046-private-windows-get-only-web-pages.md)                                                     |
| 0047 | [A removed device's packs are taken in, not claimed; its snapshots stay](0047-removed-device-packs-taken-in-not-claimed.md)                                             |
| 0047 | [A removed device's packs are taken in, not claimed; its snapshots stay](0047-removed-device-packs-taken-in-not-claimed.md)                                             |
| 0048 | [Changes made here go into the state before what came from elsewhere](0048-changes-here-before-changes-from-elsewhere.md)                                               |
| 0048 | [Changes made here go into the state before what came from elsewhere](0048-changes-here-before-changes-from-elsewhere.md)                                               |
| 0049 | [Sync stays inside a list and inside a time bound](0049-sync-stays-inside-a-list-and-a-time-bound.md)                                                                   |
| 0049 | [Sync stays inside a list and inside a time bound](0049-sync-stays-inside-a-list-and-a-time-bound.md)                                                                   |
| 0050 | [The archive never deletes what the user kept; a smaller archive needs a backup here](0050-the-archive-never-deletes-what-was-kept.md)                                  |
| 0050 | [The archive never deletes what the user kept; a smaller archive needs a backup here](0050-the-archive-never-deletes-what-was-kept.md)                                  |
| 0051 | [Shared state changes by edits, never by writing back a copy](0051-shared-state-changes-by-edits.md)                                                                    |
| 0051 | [Shared state changes by edits, never by writing back a copy](0051-shared-state-changes-by-edits.md)                                                                    |
| 0052 | [One writer for an entry's list](0052-one-writer-for-an-entrys-list.md)                                                                                                 |
| 0052 | [One writer for an entry's list](0052-one-writer-for-an-entrys-list.md)                                                                                                 |
| 0053 | [A list deletion that has begun completes, also after a stop](0053-a-begun-list-deletion-completes.md)                                                                  |
| 0053 | [A list deletion that has begun completes, also after a stop](0053-a-begun-list-deletion-completes.md)                                                                  |
| 0054 | [What a check at the boundary covers](0054-what-a-check-at-the-boundary-covers.md)                                                                                      |
| 0054 | [What a check at the boundary covers](0054-what-a-check-at-the-boundary-covers.md)                                                                                      |
| 0055 | [The server reports its limits and its database; pages end by bytes](0055-server-reports-its-limits.md)                                                                 |
| 0055 | [The server reports its limits and its database; pages end by bytes](0055-server-reports-its-limits.md)                                                                 |
| 0056 | [Firefox containers: kept per tab, reopened on this device only](0056-firefox-containers-kept-on-this-device.md)                                                        |
| 0056 | [Firefox containers: kept per tab, reopened on this device only](0056-firefox-containers-kept-on-this-device.md)                                                        |
| 0057 | [Join answers and backup envelopes are bound to their context too](0057-join-answers-and-envelopes-bound-to-context.md)                                                 |
| 0057 | [Join answers and backup envelopes are bound to their context too](0057-join-answers-and-envelopes-bound-to-context.md)                                                 |
| 0058 | [Undo applies a step to the entries as they are now](0058-undo-applies-a-step-to-the-state-as-it-is.md)                                                                 |
| 0058 | [Undo applies a step to the entries as they are now](0058-undo-applies-a-step-to-the-state-as-it-is.md)                                                                 |
| 0059 | [A pack with events left out is not counted as read](0059-a-pack-with-events-left-out-is-not-read.md)                                                                   |
| 0059 | [A pack with events left out is not counted as read](0059-a-pack-with-events-left-out-is-not-read.md)                                                                   |
| 0060 | [AGPL for extension and server, name and icon kept, contributions with a sign-off](0060-licence-notice-and-contributions.md)                                            |
| 0060 | [AGPL for extension and server, name and icon kept, contributions with a sign-off](0060-licence-notice-and-contributions.md)                                            |
| 0061 | [One privacy statement everywhere; Firefox declares the sync as optional data](0061-privacy-statement-and-data-declarations.md)                                         |
| 0061 | [One privacy statement everywhere; Firefox declares the sync as optional data](0061-privacy-statement-and-data-declarations.md)                                         |
| 0062 | [Supported: Chrome and Firefox; other Chromium browsers by the APIs they have](0062-supported-browsers-and-systems.md)                                                  |
| 0062 | [Supported: Chrome and Firefox; other Chromium browsers by the APIs they have](0062-supported-browsers-and-systems.md)                                                  |
| 0063 | [Moving or copying out of a private list asks first](0063-leaving-a-private-list-asks.md)                                                                               |
| 0063 | [Moving or copying out of a private list asks first](0063-leaving-a-private-list-asks.md)                                                                               |
| 0064 | [Undo steps outlast the background sleeping](0064-undo-steps-outlast-the-background-sleeping.md)                                                                        |
| 0064 | [Undo steps outlast the background sleeping](0064-undo-steps-outlast-the-background-sleeping.md)                                                                        |
| 0066 | [A pack number taken by another pack: sent again under new numbers](0066-a-taken-pack-number-is-sent-again-under-new-numbers.md)                                        |
| 0066 | [A pack number taken by another pack: sent again under new numbers](0066-a-taken-pack-number-is-sent-again-under-new-numbers.md)                                        |
| 0067 | [Entries from another device deeper than the bound are lifted](0067-synced-entries-deeper-than-the-bound-are-lifted.md)                                                 |
| 0067 | [Entries from another device deeper than the bound are lifted](0067-synced-entries-deeper-than-the-bound-are-lifted.md)                                                 |
| 0069 | [Labs: experiments the user switches on, until they graduate or go](0069-labs-for-experiments.md)                                                                       |
| 0069 | [Labs: experiments the user switches on, until they graduate or go](0069-labs-for-experiments.md)                                                                       |
| 0072 | [Nothing written before 0.48.12 is read, no join with an older Tab-Bat](0072-nothing-before-0-48-12-is-read.md)                                                         |
| 0072 | [Nothing written before 0.48.12 is read, no join with an older Tab-Bat](0072-nothing-before-0-48-12-is-read.md)                                                         |
| 0076 | [Component tests: Testing Library in happy-dom, not Vitest's browser mode](0076-component-tests-with-happy-dom.md)                                                      |
| 0076 | [Component tests: Testing Library in happy-dom, not Vitest's browser mode](0076-component-tests-with-happy-dom.md)                                                      |
| 0077 | [A Firefox smoke flow over WebDriver BiDi, the extension as a temporary add-on](0077-firefox-smoke-flow-over-webdriver-bidi.md)                                         |
| 0077 | [A Firefox smoke flow over WebDriver BiDi, the extension as a temporary add-on](0077-firefox-smoke-flow-over-webdriver-bidi.md)                                         |
| 0080 | [Settings sync automatically only through the storage locations](0080-settings-sync-only-through-storage-locations.md)                                                  |
| 0080 | [Settings sync automatically only through the storage locations](0080-settings-sync-only-through-storage-locations.md)                                                  |
| 0086 | [Firefox asks for the data consent together with the address](0086-firefox-asks-the-data-consent-with-the-address.md)                                                   |
| 0086 | [Firefox asks for the data consent together with the address](0086-firefox-asks-the-data-consent-with-the-address.md)                                                   |
| 0087 | [`scripting` is asked for with the page search](0087-scripting-asked-with-the-page-search.md)                                                                           |
| 0087 | [`scripting` is asked for with the page search](0087-scripting-asked-with-the-page-search.md)                                                                           |
| 0088 | [Saved tabs of private lists load no icons from their sites](0088-saved-tabs-of-private-lists-load-no-icons-from-their-sites.md)                                        |
| 0088 | [Saved tabs of private lists load no icons from their sites](0088-saved-tabs-of-private-lists-load-no-icons-from-their-sites.md)                                        |
| 0089 | [A dialog steps aside to show an entry in the tree](0089-a-dialog-steps-aside-to-show-an-entry-in-the-tree.md)                                                          |
| 0089 | [A dialog steps aside to show an entry in the tree](0089-a-dialog-steps-aside-to-show-an-entry-in-the-tree.md)                                                          |
| 0090 | [The virtual list keeps its height while the scrollbar is dragged](0090-the-virtual-list-keeps-its-height-while-the-scrollbar-is-dragged.md)                            |
| 0090 | [The virtual list keeps its height while the scrollbar is dragged](0090-the-virtual-list-keeps-its-height-while-the-scrollbar-is-dragged.md)                            |
| 0093 | [A list's record is written only when it changed](0093-a-list-record-is-written-only-when-it-changed.md)                                                                |
| 0094 | [The smaller shared values change by edits too; a mark of work to do comes first](0094-marks-of-work-to-do-and-the-smaller-shared-values.md)                            |
| 0095 | [The page search leaves private lists out](0095-the-page-search-leaves-private-lists-out.md)                                                                            |
| 0097 | [A list shown read only is made sound like a backup](0097-read-only-lists-are-bounded-like-a-backup.md)                                                                 |
| 0098 | [The import reads a storage location's daily backup](0098-the-import-reads-a-storage-locations-daily-backup.md)                                                         |
| 0103 | ["Start over" ends the settings page; Labs comes before it](0103-start-over-ends-the-settings-page.md)                                                                  |
| 0106 | [A backup of the server is put back by a command, as a new database](0106-a-server-backup-is-put-back-by-a-command.md)                                                  |
| 0107 | [The publish check for contributions: no terms without the secret, the address a warning, nothing that matched in the log](0107-the-publish-check-for-contributions.md) |
| 0108 | [Settings from a storage location that would need a look are not taken in unasked](0108-settings-from-a-storage-location-that-need-a-look-stay.md)                      |
| No.  | Decision                                                                                                                                                                |
| No.  | Decision                                                                                                                                                                |
