# Website primer

A brief for building the websites of Tab-Bat: https://tab-bat.com/en/ in English and https://tab-bat.com/de/ in German (tab-bat.de forwards there). It is meant to be read on its own, by a person or an AI session that has not worked on Tab-Bat. Where it says "the repository", it means https://github.com/tab-bat/tab-bat.

## What Tab-Bat is

Tab-Bat is a browser extension for Chrome and Firefox that shows all browser windows and their tabs as one tree, in a window of its own, and keeps the windows you close: named ones for good, the others in the archive for a while. A kept window opens again with a click. Windows belong to lists ("Work", "Home"); private windows show while they are open and are never stored unless you keep one in a list; a storage location the user chooses syncs the lists between devices, end-to-end encrypted by default, without an account. It is open source (AGPL-3.0-or-later), has no analytics and is made by one maintainer together with Claude, an AI model by Anthropic (the README says so; the website may say it too, plainly).

It is inspired by Tabs Outliner, a Chrome extension that has shown "windows and tabs as a tree" for many years. Tab-Bat is an independent program without any code from Tabs Outliner and has no affiliation with its developer. It imports Tabs Outliner exports.

## Changed claims to check on the website (2026-11-29, #137)

The extension's own texts were checked against the code, and these claims changed. Check the website's pages for the old wording:

- **Encryption is the default, not always:** "end-to-end encrypted by default"; the user can choose no encryption. Not "everything is encrypted" or "the storage location sees nothing but scrambled data": it still sees device names on backups, ids, sizes and times.
- **Private windows** are never stored unless the user keeps one in a list, or sets a private list to open its windows privately: then those windows are stored in that list, sealed with its key.
- **Closing and the archive:** see "What must not be claimed" below. Named and favorite windows stay for good; a window with notes keeps its notes and marked tabs, its other open tabs go to the archive. The clean-up never suggests a tab with a note or a favorite mark.
- **The local folder is Chrome only:** wherever the three kinds of storage location are named, the folder carries "(Chrome)" or "in Chrome".
- **Firefox has a sidebar,** not a side panel: the quick list's button says "In the sidebar" there, and the sidebar does not follow to another window. Docking is Chrome only.
- **The Tab-Bat server** (`server/README.md`): with a key the lists, notes and settings arrive encrypted, but the server still sees device names on backups, ids, sizes and times; if the server is lost, the devices upload again only the lists they load, and the server's daily backups are gone without a backup of the server.
- **The quick list** shows open and named windows and favorites (not only open windows and favorites).

## For whom

- **People who use Tabs Outliner** and want the same way of working, also in Firefox, with sync between devices and an open source program. They know the idea already: the site should show quickly that the tree, saved windows, notes and the keyboard are there, and how to import their export.
- **People with many windows and tabs** who close the browser and want to find everything again, sort windows by topic, and keep work and home apart.
- **People who care where their data goes:** no account, nothing to the developer, sync only through a place they choose, encrypted on the device.

## Key messages

In this order of weight:

1. **All windows and tabs as one tree, and the windows you close are kept:** named ones for good as saved windows, the others in the archive for a while; undo for almost everything; automatic backups. (Changed on 2026-11-29: before, this said "nothing is lost when you close them", which is not true for single tabs and for the archive's limit. Check the website's texts for that claim; see "What must not be claimed".)
2. **Your data stays yours.** The one privacy statement, word for word: "Without a storage location everything stays in the browser; with one, your lists go, end-to-end encrypted by default, only to the place you set up. Nothing goes to the developer, no analytics."
3. **Sync without an account,** through a storage location you choose: a folder your cloud's program syncs (Chrome only), WebDAV, or a Tab-Bat server you run yourself. Also between Chrome and Firefox.
4. **Private windows stay private:** shown while open, never stored unless you keep one; private lists with a key of their own.
5. **Open source and free,** in both stores, in English and German.

## Tone

- Plain and honest. Say what Tab-Bat does, in short sentences. No hype ("revolutionary", "supercharge", "the best"), no invented numbers or testimonials, no countdowns, no comparison tables that put others down. Tabs Outliner is named with respect, as the inspiration.
- Address the reader as "you"; in German informally as "du", as the extension does.
- Name limits where they matter: the local folder is Chrome only; Firefox cannot open `file://` addresses; under Wayland on Linux window positions are up to the window manager.
- German is written for German readers, not translated word by word.

### Terms

One word per thing, the same as in the extension (from `src/lib/i18n/GLOSSARY.md` in the repository):

| English                                                 | German                                | Not                                                                 |
| ------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------- |
| tree (the whole view)                                   | Baum                                  |                                                                     |
| list (one named list: "Work", "Home")                   | Liste                                 | not for the whole view                                              |
| window, tab, entry                                      | Fenster, Tab, Eintrag                 | item / Element                                                      |
| saved window, archive                                   | gespeichertes Fenster, Archiv         |                                                                     |
| child tab                                               | Unter-Tab                             | sub-tab                                                             |
| private window, private list                            | privates Fenster, private Liste       |                                                                     |
| storage location (a folder, WebDAV or a Tab-Bat server) | Speicherort                           | storage, place / Speicher, Ort                                      |
| sync (verb and noun)                                    | abgleichen, Abgleich                  | synchronize / Sync, synchronisieren                                 |
| device (a browser profile using Tab-Bat)                | Gerät                                 | computer, machine / Rechner, Computer                               |
| key (TBK-…), passphrase, comparison code                | Schlüssel, Passphrase, Vergleichscode | code, recovery key / Code, Wiederherstellungsschlüssel              |
| backup                                                  | Backup                                | Sicherung                                                           |
| favorite, quick list                                    | Favorit, Schnellwahl                  | star / Stern                                                        |
| extension                                               | Erweiterung                           | add-on / Add-on (except in the store's own name, "Firefox Add-ons") |

American spelling in English (color, gray, favorite).

## Suggested pages

The same structure on both sites; each page links to its counterpart in the other language.

1. **Home:** one sentence of what it is, a screenshot of the tree, the five key messages, buttons to both stores, a link to the source code.
2. **Features:** the overview from `docs/FEATURES.md`, grouped as it is there (the tree, working with it, opening and closing, finding things, lists and devices, private windows, storage locations and sync, backups, clean-up, appearance), with screenshots. A section "Coming from Tabs Outliner": import of the export, what is the same, what differs.
3. **Privacy:** the privacy statement, then what is stored in the browser, what leaves it and when, what a storage location still sees despite the encryption, the diagnostic log, how to delete everything, the permissions and why. Source: `docs/PRIVACY.md`, which is also the privacy policy the store listings link to; the German page takes the German statement, `docs/PRIVACY.de.md`, which says the same (the English one counts where they differ). The page says the same or links to it.
4. **Sync and storage locations:** what a storage location is, the three kinds (local folder in Chrome, WebDAV, Tab-Bat server), the key and why to write it down, adding a second device (joining with the comparison code), private lists and invitations, what syncs and what not. A short guide for the Tab-Bat server points to `server/README.md`.
5. **Help and FAQ:** the help texts of the extension (`src/lib/i18n/messages/help.ts`, English and German side by side), plus questions such as: Is it free? Does it work in Edge, Brave, Vivaldi? (Chromium browsers run the Chrome version and should work, but are not tested.) What happens to my tabs if I remove it? How do I move from Tabs Outliner? How do I report a bug? (GitHub issues; the diagnostic log.)
6. **Download:** links to the Chrome Web Store and to Firefox Add-ons (Chrome: https://chromewebstore.google.com/detail/tab-bat/ndoedkiidiahnjfdgijfabcjeccimnmk; Firefox: https://addons.mozilla.org/firefox/addon/tab-bat/), the supported versions (Chrome 116 or newer; Firefox 140 or newer), and that only these listings and the releases of the repository are Tab-Bat.
7. **Open source:** the repository, the licence (AGPL-3.0-or-later, in one plain sentence as in the README), how to contribute (`CONTRIBUTING.md`), how security problems are reported (`SECURITY.md`), how it is made.
8. **Changelog:** what changed per version, from `CHANGELOG.md` (versions before 1.0.0 were development versions and need not be shown in full).

## Sources

The website says nothing these documents do not say. When they change, the website follows. Take them from `main` (or the tag of the version in the stores): a release branch (`release/1.1.0`) and its `## Unreleased` in the changelog already describe the next version, which the stores do not have yet.

| Topic                                            | Source in the repository                       |
| ------------------------------------------------ | ---------------------------------------------- |
| What Tab-Bat can do                              | `docs/FEATURES.md`                             |
| Privacy, permissions                             | `docs/PRIVACY.md`, German `docs/PRIVACY.de.md` |
| Short description, licence, browsers and systems | `README.md`                                    |
| Changes per version                              | `CHANGELOG.md`                                 |
| Help texts in both languages                     | `src/lib/i18n/messages/help.ts`                |
| Terms in both languages                          | `src/lib/i18n/GLOSSARY.md`                     |
| Store texts in both languages                    | `docs/store/`                                  |
| The Tab-Bat server                               | `server/README.md`                             |
| Name, icon                                       | `NOTICE`, `assets/icon.svg`                    |

## Screenshots

From the real extension, never mock-ups. `npm run screenshots:website` (needs the test browsers from `npm run browsers:install`) builds Tab-Bat, fills a fresh test profile with the same sample tree as the store pictures (real public pages, sample names) and takes Tab-Bat's own views as they are: no caption, no background, no browser frame. They go to `local/website/<lang>/<theme>/`, for `en` and `de` and the themes `light` and `dark` (the presets "Light" and "Dark"), each as PNG and as WebP of the same name, at device pixel ratio 2 (the sizes below are the files' pixels; show them at half):

| Name         | Size (pixels)   | What it shows                                                                                                         |
| ------------ | --------------- | --------------------------------------------------------------------------------------------------------------------- |
| `tree`       | 840×1440        | The sample tree: three open windows (one named, one a favorite), a section and saved windows.                         |
| `saved`      | 840×1440        | The same with the first two open windows folded, so that the saved windows below show.                                |
| `search`     | 840×1440        | The search for "bat", its hits marked within the whole tree.                                                          |
| `quick-list` | 720×about 666   | The quick list at the toolbar icon on its own: favorites, open and named closed windows.                              |
| `lists`      | 840×1440        | Three lists ("Home" folded, "Work", the private "Health") and another device's tree below.                            |
| `many-tabs`  | 840×1440        | 450 windows with 6000 tabs, all folded, with the counter at the top.                                                  |
| `side-panel` | 720×1440        | The tree in the browser's side panel, scrolled to the window it is in (the Wikipedia window).                         |
| `settings`   | 2200×about 1714 | The settings page "Settings" with its navigation and the section "Appearance" open, cut below its last whole setting. |
| `setup`      | 840×1440        | The setup's first step, at the top of the tree as after installing.                                                   |

The quick list and the settings are cut to their content, so their height varies a little with the language. The pictures show Chrome's rendering; Firefox looks the same. The store pictures with captions come from `npm run screenshots` into `local/store/` (what each shows: [docs/store/README.md](store/README.md#screenshots)). `local/` is not in the repository: take the pictures from a fresh run after the interface changed, and never use screenshots of anyone's real tree. For more or other pictures, extend `scripts/screenshots/` (the sample and the views in `sample.mjs`, the outputs in `store.mjs` and `website.mjs`) rather than taking them by hand.

## What must not be claimed

- **Not "nothing ever leaves your browser".** True only without a storage location. With one, the lists go there, encrypted by default (and readable there if the user chose no encryption). The tree may also load a tab's icon from its website, as the browser does. Use the privacy statement above.
- **Not "zero-knowledge" or "the storage location sees nothing".** It still sees structure: how many lists, when they change, device ids, sizes and times (`docs/PRIVACY.md`, "What a storage location still sees").
- **Not "military-grade" or similar.** Say: encrypted on the device with AES-GCM, with a key only your devices have; a passphrase is only as strong as the passphrase.
- **Not features it does not have:** no account or cloud of its own, no mobile app, no sync through the browser's own sync, no local folder in Firefox, no support promised for Edge, Brave, Vivaldi or Opera (they should work, untested), no screen-reader certification.
- **Not "a Tabs Outliner clone" or "the new Tabs Outliner",** and no use of its name or look as if related. "Inspired by Tabs Outliner" and "imports Tabs Outliner exports" are right. Pictures, headlines and short descriptions do not name it; the store listings name it once, in the long description, and the website in its "Coming from Tabs Outliner" section and where it says what inspired Tab-Bat.
- **Not "nothing is lost when you close something" or "everything you close stays".** What is true: a window you close is kept: named and favorite windows (and those set to open tab by tab) for good as saved windows, the others in the archive for a while (each list keeps the last 20 by default; the archive can be made larger or switched off); notes and tabs with a note or a favorite mark in such a window stay saved. A single tab you close in the browser goes, unless it has a note or a favorite mark; "Close and keep" in Tab-Bat keeps it. Undo (Ctrl+Z) and the automatic backups bring back what went. Short form, as the extension says it: "keeps the windows you close: named ones for good, the others in the archive for a while" (German: „hebt geschlossene Fenster auf: benannte dauerhaft, die anderen eine Zeit lang im Archiv“).
- **No numbers** of users, speed or ratings that nobody measured.
- **Not "free forever" or promises about future plans.** The licence is what is certain.

## Name and logo

- The name is "Tab-Bat", with a hyphen and both capitals, in every language. The technical name is `tab-bat` (the repository, the store URL slug, file names).
- The icon is `assets/icon.svg` (PNG renderings in `public/icon/`). Use it as it is: no changed colors, no other shapes, no text inside it.
- Name and icon are not under the open source licence; `NOTICE` holds the terms. A modified version must use a name and icon of its own; the website may say so in the "Open source" page.
- Do not use the names or logos of browsers, clouds or Tabs Outliner beyond the plain mention of the name (and the official store badges, under their makers' rules).

## For the maintainer to check

A website brings duties of its own, which differ by country. This is not legal advice; check what applies:

- A German website (and often any website run from Germany) usually needs an imprint (Impressum) with the name and a postal address of whoever runs it, and a privacy statement for the website itself: what the hosting stores (server logs with IP addresses), any fonts, scripts or embeds loaded from other servers, and cookies. That statement is about the website, not about the extension; the extension's privacy policy stays `docs/PRIVACY.md`.
- Keep the website free of trackers and third-party resources where possible (fonts hosted on the site itself, no analytics), so that its privacy statement stays short and matches the extension's promise.
- The imprint's personal data does not go into the repository: no name, address or private email in the website's sources if they are kept there. Fill them in where the site is deployed, or keep those files outside the repository.
