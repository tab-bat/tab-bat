# Store texts

The texts and answers for the Chrome Web Store and Firefox Add-ons (addons.mozilla.org, AMO), kept in the repository so that a change of a permission or of what leaves the browser changes them in the same pull request. The forms themselves are filled in by the maintainer; nothing here is uploaded by a script.

| File                           | Store, language                                                                     |
| ------------------------------ | ----------------------------------------------------------------------------------- |
| [chrome-en.md](chrome-en.md)   | Chrome Web Store, English listing, and the privacy practices tab (once, in English) |
| [chrome-de.md](chrome-de.md)   | Chrome Web Store, German listing                                                    |
| [firefox-en.md](firefox-en.md) | AMO, English listing, data collection, privacy policy, notes for reviewers          |
| [firefox-de.md](firefox-de.md) | AMO, German listing and privacy policy                                              |

Each file's headings name the form field; the text to paste is inside the `text` blocks below a heading. Placeholders in angle brackets are filled in by the maintainer (none left: website, privacy pages and support address are set), never with a private address or a real name in the repository. The texts use the words of the [glossary](../../src/lib/i18n/GLOSSARY.md) in both languages and the one privacy statement of [decision 0015](../decisions/0015-permissions-privacy.md); [FEATURES.md](../FEATURES.md) is their source.

## Where each block goes

### Chrome Web Store (developer dashboard)

| Block                     | Dashboard                                                                                                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name, Summary             | Come from the package (`extName`, `extDescription` in `public/_locales/<lang>/messages.json`)                                                                          |
| Description               | Store listing → Description, per language                                                                                                                              |
| Category, Language        | Store listing → Category, Language                                                                                                                                     |
| Graphics                  | Store listing → Store icon, Screenshots, Small promo tile                                                                                                              |
| Additional fields         | Store listing → Official URL, Homepage URL, Support URL, Mature content                                                                                                |
| Single purpose            | Privacy practices → Single purpose description                                                                                                                         |
| Permission justifications | Privacy practices → one field per permission, at most 1000 characters each; the optional host permission `<all_urls>` gets no field (its block is kept for the record) |
| Remote code               | Privacy practices → "Are you using remote code?"                                                                                                                       |
| Data usage                | Privacy practices → Data usage: the checkboxes and the three certifications                                                                                            |
| Privacy policy URL        | Privacy practices → Privacy policy                                                                                                                                     |

### Firefox Add-ons (developer hub)

| Block                                  | Developer hub                                                                                                                                                                    |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name, Add-on URL, Summary, Description | Edit product page → Describe add-on, per language (the language menu at the top)                                                                                                 |
| Categories, Tags                       | Edit product page → Categories; Tags                                                                                                                                             |
| Graphics                               | Edit product page → Images (screenshots)                                                                                                                                         |
| Additional details                     | Edit product page → Additional details (homepage, support email and website), and License                                                                                        |
| Data collection                        | Nothing to fill in: AMO reads it from the manifest and shows it on the listing                                                                                                   |
| Privacy policy                         | Edit product page → Privacy policy                                                                                                                                               |
| Notes for reviewers                    | Upload new version → "Notes to Reviewers", with the sources zip as "source code"                                                                                                 |
| Version notes                          | Upload new version → "Release notes" (English, the add-on's default language); the German text afterwards: Manage status & versions → the version → the language menu at the top |

The developer hub shows its own labels in the browser's language; what is typed into a field belongs to the language the page edits (on upload, the default language, English).

On the Chrome Web Store, a permission new in a version gets its justification field only once that version's package is uploaded: upload the package first (it stays a draft), fill in the new field and the changed texts, then submit them together.

## Screenshots

`npm run screenshots` (needs the test browsers) writes the pictures into a folder per store, 1280×800 each, with the caption on the picture. The sample tree is built through the app itself; the pages are real public sites, and a run that fails on a lost connection or a timeout is tried once more. Each run clears the folders it writes before writing them. No picture and no caption names another extension.

| Folder                   | For                                      | Contains                                                                          |
| ------------------------ | ---------------------------------------- | --------------------------------------------------------------------------------- |
| `local/store/chrome/de/` | Chrome Web Store, German listing         | `01`–`05`, `promo-440x280`; `extra/06-colors` only if the dashboard takes a sixth |
| `local/store/chrome/en/` | Chrome Web Store, English listing        | `01`–`05`, `promo-440x280`; `extra/06-colors` only if the dashboard takes a sixth |
| `local/store/firefox/`   | AMO, all languages (one set of pictures) | `01`–`06`, in English, with captions true for Firefox                             |

| File            | Shows                                                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `01-tree`       | The tree: open and saved windows, nested tabs                                                                              |
| `02-saved`      | Saved windows with a section, notes and favorites; undo and automatic backups                                              |
| `03-search`     | The search, its matches within the whole tree; in front of it the quick list at the toolbar icon (favorites, open windows) |
| `04-lists`      | List heads (one of them private, with its mark) and another device's open windows                                          |
| `05-many-tabs`  | A large tree: 450 windows and 6000 tabs in the overview at the top                                                         |
| `06-colors`     | Four of the color schemes side by side                                                                                     |
| `promo-440x280` | The small promo tile of the Chrome Web Store: icon, name and tagline                                                       |

- **Chrome Web Store:** at most five screenshots, per language: `01`–`05` from `local/store/chrome/en/` for the English listing and from `local/store/chrome/de/` for the German one, and `promo-440x280` from the same folder.
- **AMO:** no practical limit on the number of screenshots ("There isn't a practical limit to the number of screenshots", [Extension Workshop: Creating an appealing add-on listing](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/), checked 2026-11); 1280×800 is the largest size it shows. It keeps **one set of screenshots for all languages**, only their captions are per language: `01`–`06` from `local/store/firefox/`, with the captions in [firefox-en.md](firefox-en.md#graphics) and [firefox-de.md](firefox-de.md#graphics). The pictures are taken in Chrome; the tree looks the same in Firefox. The Firefox set differs where Firefox has less or other words: `04` names only WebDAV and a Tab-Bat server as storage locations (Firefox has no local folder), and the quick list in `03` says "sidebar" where Chrome says "side panel".

The release notes of a version ("Version notes" on AMO; Chrome has none) are the version's section of [CHANGELOG.md](../../CHANGELOG.md), as in the GitHub release.

## What must match

Before every upload (step 2 of [RELEASING.md](../RELEASING.md)), and in every pull request that adds a permission or a new place that stores or sends data:

- [ ] **Manifest:** `permissions`, `optional_permissions`, `optional_host_permissions` and `data_collection_permissions` in the manifest builder of `wxt.config.ts`, per browser.
- [ ] **Permission justifications** in [chrome-en.md](chrome-en.md#permission-justifications): one heading per Chrome permission, no more, no fewer (checked by `src/lib/store-texts.test.ts`); the Firefox permissions all named in the notes for reviewers in [firefox-en.md](firefox-en.md#notes-for-reviewers) (checked too).
- [ ] **Data declaration:** the line in [firefox-en.md](firefox-en.md#data-collection) is the manifest's `data_collection_permissions` (checked); the Chrome data usage answers say the same in Chrome's categories.
- [ ] **[PRIVACY.md](../PRIVACY.md) and its German version [PRIVACY.de.md](../PRIVACY.de.md):** their permissions tables name every permission of both manifests (checked), "What leaves the browser" names every place data goes (and every way websites are reached on the user's behalf), and "What is stored in the browser" names what the code stores. The German version says the same as the English one, section for section (the same headings: checked).
- [ ] **The listings and the privacy policy fields** here name whatever "What leaves the browser" in PRIVACY.md names (the storage location, files, the visits of "Get missing titles", the icons).
- [ ] **README** and the descriptions here: the same privacy statement, word for word, and no feature the code does not have.
- [ ] **The store forms** as they are in the dashboards: the same as the files here. A field changed in a dashboard is changed here too.
- [ ] **Screenshots** (`npm run screenshots`) show the current interface, with sample data only.
- [ ] **Placeholders** filled in: support email (filled in: info@tab-bat.com), website URL (filled in: https://tab-bat.com/), the privacy pages of the website (filled in: https://tab-bat.com/en/privacy/ and https://tab-bat.com/de/datenschutz/), and the store links in the README ("Official versions") once the listings exist.
