# Decisions

Lasting decisions about Tab-Bat, one file per topic. Each file states what holds now: the context in brief, the decisions grouped under sub-headings, the rejected alternatives that still matter. Read the files that touch your change before you start.

## Rules

- **One file per topic, stating the current state.** No history: what was replaced is removed, not kept beside the new rule.
- **A new decision on an existing topic amends that file:** a dated paragraph (or bullets) in the right sub-heading that names the issue, for example "2026-12-03 (#140): …", and the content it supersedes removed in the same change.
- **A decision goes in with the change that makes it true.** Until it is built, it is a comment on its issue ("Decided: …"); the commit or pull request that builds it moves it here, so that these files never describe code that does not exist yet. At once only what holds already: rules for how we work, facts about the current state, and rejections ("not this, because …").
- **A new file only for a genuinely new topic**, with the next free number. Numbers are not reused.
- **Record a decision only when there were real alternatives** and someone would later ask "why is it so?". Everything else is a code comment or a line in [FEATURES.md](../FEATURES.md); lists that grow with the code (node types, shortcuts, settings) belong in the code and in FEATURES.md, not here.
- **Mention a decision by its file**: a link (`[0009](0009-sync-engine.md)`) in documents, "decision 0009" in code. `src/lib/docs-links.test.ts` fails on a mention of a number that has no file.
- At every milestone the decisions changed since the last one are reviewed ([RELEASING.md](../RELEASING.md)).

## Topics

### Principles

- [0001. Foundations](0001-foundations.md): English in the repository, pure logic with thin browser glue, keep when in doubt.

### The tree and the browser

- [0003. Tree and browser](0003-tree-and-browser.md): node ids, the tree model, recognizing windows, tab order and groups.
- [0004. Closing, archive and undo](0004-closing-archive-undo.md): what closing keeps, the archive's bounds, undo and redo.
- [0008. Lists](0008-lists.md): the list as the unit of keeping and syncing; deleting a list safely.

### Private data

- [0002. Private data](0002-private-data.md): what private windows may reach, one writer for an entry's list, moving between private and normal.
- [0011. Private lists](0011-private-lists.md): a list sealed with its own key; joining, locking, leaving.

### Backups and data from outside

- [0005. Backups and import](0005-backups-import.md): automatic backups, a backup before every update, the format and its fields, import and restore.
- [0006. Data from outside](0006-data-from-outside.md): checks at the boundary, depth, addresses that open by themselves.

### Sync

- [0007. Storage locations and keys](0007-storage-and-keys.md): storage locations, encryption, ciphertexts bound to their context, joining, which formats are read.
- [0009. Sync engine](0009-sync-engine.md): event log and merge, packs and cursors, bounds of a round, shared state changed by edits.
- [0010. Devices, snapshots and tidying up](0010-devices-snapshots.md): device identity, removing a device, snapshots, tidying up.
- [0012. The Tab-Bat server](0012-server.md): the encrypted mailbox, its limits, its database id, putting a backup back.

### Settings and interface

- [0013. Settings and Labs](0013-settings-labs.md): where settings live and how they travel, changes that wait for a look, the settings page, Labs.
- [0016. Interface and texts](0016-interface.md): tree window and side panel, interaction defaults, translation and glossary.
- [0014. Diagnostic log and search](0014-diagnostics-search.md): the two features that read what is open.
- [0020. What is new](0020-news.md): a line once after an update to a new milestone, its texts per milestone, kept with each change.
- [0021. The developer menu](0021-dev-menu.md): a hidden page of the settings for testing, opened by clicking the version; hidden is not protection.

### Browsers, permissions, privacy

- [0015. Permissions and privacy declarations](0015-permissions-privacy.md): when permissions are asked for, one privacy statement, the Firefox data consent.
- [0017. Browser support](0017-browser-support.md): supported browsers and systems, telling them apart, Firefox containers.

### Project

- [0018. Tests and tooling](0018-tests-tooling.md): unit, component and browser tests, static checks, project statistics.
- [0019. Project, licence and publishing](0019-project.md): public documentation, how issues are handled, branches, releases and CI, what may be published, licence and contributions, local build and store version.
- [0022. The website](0022-website.md): the website in `website/`, the extension's texts from the newest release tag, QA and production deploys, no version number, the legal notice only from secrets.
