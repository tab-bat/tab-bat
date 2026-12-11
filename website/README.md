# tab-bat.com

The website of Tab-Bat, https://tab-bat.com/en/ in English and https://tab-bat.com/de/ in German (tab-bat.de forwards there). A static [Astro](https://astro.build) site, served by nginx from a Docker image. Why it lives here and how it is deployed: [decision 0022](../docs/decisions/0022-website.md).

```bash
cd website
npm ci                  # Node 26 or newer
npm run dev             # http://localhost:4321
npm run verify          # format check, astro check, build: the gate before every commit
npm run glossary:check  # the built pages against the extension's glossary (after a build)
npm run format          # Prettier
```

`dev`, `build` and `check` first run `npm run texts`, which writes the extension's texts into the website's sources (see [Texts from the extension](#texts-from-the-extension)).

The image, built locally (Docker with BuildKit):

```bash
npm run texts
docker build -t tab-bat.com .
docker run --rm -p 8080:8080 tab-bat.com
```

That image shows a placeholder instead of the legal notice; how to build it with the real one: [Legal notice](#legal-notice).

## How to work here

- This file decides the content: who the website is for, what it says, the words it uses and what it must not claim. The rules of the whole repository hold as well ([CONTRIBUTING.md](../CONTRIBUTING.md)): English in the repository except the German page texts, issues and branches as for the extension, the checklist for changes.
- The website says nothing its [sources](#sources) do not say. A change of the extension that users notice checks the website in the same change (CONTRIBUTING, checklist item 13, "Outside texts").
- `npm run verify` and `npm run glossary:check` pass before every commit; CI runs both whenever something they read changed.
- The maintainer decides. Prepare decisions with short context, options and one recommendation, and say plainly when an idea is weak, risky or more work than it is worth.

## The brief

### What Tab-Bat is

Tab-Bat is a browser extension for Chrome and Firefox that shows all browser windows and their tabs as one tree, in a window of its own, and keeps the windows you close: named ones for good, the others in the archive for a while. A kept window opens again with a click. Windows belong to lists ("Work", "Home"). Private windows show while they are open and are never stored unless you keep one in a list, add a link or page from one after Tab-Bat asks, or set a private list to open its windows privately. A storage location the user chooses syncs the lists between devices, end-to-end encrypted by default, without an account. It is open source (AGPL-3.0-or-later), has no analytics and is made by one maintainer together with Claude, an AI model by Anthropic (the README says so; the website may say it too, plainly).

It is inspired by Tabs Outliner, which has shown "windows and tabs as a tree" for many years. Tab-Bat is an independent program without any code from Tabs Outliner and has no affiliation with its developer. It imports Tabs Outliner exports.

### For whom

- **People who use Tabs Outliner** and want to try Tab-Bat. They know the idea already: the site should show quickly that the tree, saved windows, notes and the keyboard are there, and how to import their export. Nothing on the site says or hints what Tabs Outliner lacks (it runs in more than Chrome, has its own sync and handles private windows).
- **People with many windows and tabs** who close the browser and want to find everything again, sort windows by topic, and keep work and home apart.
- **People who care where their data goes:** no account, nothing to the developer, sync only through a place they choose, encrypted on the device.

### Key messages

In this order of weight:

1. **All windows and tabs as one tree, and the windows you close are kept.** Named and favorite ones stay for good as saved windows, the others in the archive for a while. Undo takes back almost every change, and automatic backups keep older states.
2. **Your data stays yours.** The one privacy statement, word for word: "Without a storage location, everything stays in the browser. With one, your lists go only to the place you set up, end-to-end encrypted by default. Nothing goes to the developer, and there are no analytics."
3. **Sync without an account.** Your lists sync through a storage location you choose: a folder your cloud's program syncs (Chrome only), WebDAV, or a Tab-Bat server you run yourself. This works between Chrome and Firefox too.
4. **Private windows stay private.** They show in the tree while they are open. Tab-Bat never stores them unless you keep one in a list, add a link or page from one after Tab-Bat asks, or set a private list to open its windows privately. A private list has a key of its own.
5. **Open source and free.** Tab-Bat is in both stores, in English and German.

### Tone

- Plain and honest. Say what Tab-Bat does, in short sentences. No hype ("revolutionary", "supercharge", "the best"), no invented numbers or testimonials, no countdowns, no comparison tables that put others down. Tabs Outliner is named with respect, as the inspiration.
- Address the reader as "you"; in German informally as "du", as the extension does. German is written for German readers, not translated word by word.
- Name limits where they matter: the local folder is Chrome only (wherever the three kinds of storage location are named, the folder carries "(Chrome)" or "in Chrome"); Firefox has a sidebar, not a side panel, and docking is Chrome only; Firefox cannot open `file://` addresses; under Wayland on Linux window positions are up to the window manager.

### Terms

One word per thing, the same as in the extension ([GLOSSARY.md](../src/lib/i18n/GLOSSARY.md), which `npm run glossary:check` holds the built pages to):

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

American spelling in English (color, gray, favorite). German labels of menu items are quoted exactly as the extension shows them (`src/lib/i18n/messages/*.ts`).

### What must not be claimed

- **Not "nothing ever leaves your browser".** True only without a storage location. With one, the lists go there, encrypted by default (and readable there if the user chose no encryption). The tree may also load a tab's icon from its website, as the browser does. Use the privacy statement above.
- **Not "zero-knowledge", "everything is encrypted" or "the storage location sees nothing".** It still sees structure: how many lists, when they change, device names on backups, ids, sizes and times ([PRIVACY.md](../docs/PRIVACY.md), "What a storage location still sees"). A Tab-Bat server also sees which lists each device holds; if it is lost, the devices upload again only the lists they load, and its daily backups are gone without a backup of the server ([server/README.md](../server/README.md)).
- **Not "military-grade" or similar.** Say: encrypted on the device with AES-GCM, with a key only your devices have; a passphrase is only as strong as the passphrase.
- **Not features it does not have:** no account or cloud of its own, no mobile app, no sync through the browser's own sync, no local folder in Firefox, no support promised for Edge, Brave, Vivaldi or Opera (they should work, untested), no screen-reader certification.
- **Not "a Tabs Outliner clone" or "the new Tabs Outliner",** and no use of its name or look as if related. "Inspired by Tabs Outliner" and "imports Tabs Outliner exports" are right. Tabs Outliner is named only in the "Coming from Tabs Outliner" sections (home page, features page) and where the website says what inspired Tab-Bat, not in the header, footer, headlines or descriptions; those sections describe Tab-Bat, never what Tabs Outliner lacks.
- **Not "nothing is lost when you close something" or "everything you close stays".** What is true: a window you close is kept: named and favorite windows (and those set to open tab by tab) for good as saved windows, the others in the archive for a while (each list keeps the last 20 by default; the archive can be made larger or switched off); a window with notes keeps its notes and its tabs with a note or a favorite mark. A single tab you close in the browser goes, unless it has a note or a favorite mark; "Close and keep" in Tab-Bat keeps it. Undo (Ctrl+Z) and the automatic backups bring back what went. Short form, as the extension says it: "keeps the windows you close: named ones for good, the others in the archive for a while" (German: „hebt geschlossene Fenster auf: benannte dauerhaft, die anderen eine Zeit lang im Archiv“).
- **Private windows** are never stored unless the user keeps one in a list, sets a private list to open its windows privately (then those windows are stored in that list, sealed with its key), or adds a single link or page from one and says yes when Tab-Bat asks (then only its address and title go into the chosen list).
- **The quick list** shows open and named windows and favorites (not only open windows and favorites).
- **No numbers** of users, speed or ratings that nobody measured. **Not "free forever"** or promises about future plans: the licence is what is certain.

### Name and logo

- The name is "Tab-Bat", with a hyphen and both capitals, in every language. The technical name is `tab-bat`.
- `public/icon.svg` is a copy of [assets/icon.svg](../assets/icon.svg), used as it is: no changed colors, no other shapes, no text inside it.
- Name and icon are not under the open source licence; [NOTICE](../NOTICE) holds the terms. A modified version must use a name and icon of its own.
- No names or logos of browsers, clouds or Tabs Outliner beyond the plain mention of the name (and the official store badges, under their makers' rules).

### Pages

The same pages in both languages; each links to its counterpart in the other language.

- **Home:** one sentence of what it is, a screenshot of the tree, the five key messages, buttons to both stores, a link to the source code, the three states (open, saved, archive) as the setup's first step names them, a "Coming from Tabs Outliner" section, and the line "New in 1.x:" (`NewsTeaser.astro`). The order of its sections is `homeSections` in `src/content/home.ts`.
- **Features:** the overview of [FEATURES.md](../docs/FEATURES.md), grouped as it is there, close to its wording, with its limits (Chrome only, defaults, what is not kept), with screenshots and a "Coming from Tabs Outliner" section (how to import the export, and how to find one's way in Tab-Bat, in Tab-Bat's words). Texts in `src/content/features.ts`. Every section names its pictures or says why it has none (`pictures`, required by the type); the build stops when the two languages differ in their sections or pictures.
- **What is new:** the news of every milestone, newest first, as the extension's settings page "What is new" lists them: the extension's `src/lib/i18n/messages/news.ts`, never written here ([Texts from the extension](#texts-from-the-extension)). All browsers' news, those of one browser marked "Only in Chrome" or "Only in Firefox"; an entry links to the section of the features page its part of the help is about (`src/content/news.ts`; a section that no longer exists fails the build). The home page has one line "New in 1.x:" with the first titles of the newest milestone, linking there (`NewsTeaser.astro`).
- **Privacy:** the extension's privacy policy, [PRIVACY.md](../docs/PRIVACY.md) and [PRIVACY.de.md](../docs/PRIVACY.de.md) as they are (the English one counts where they differ). The store listings link to it.
- **Statistics:** tests, coverage, guards, code per area and project numbers of each release, as tiles, small bar charts (SVG drawn at build time, no script) and the same numbers as tables. From `docs/stats/history.json` (see [Texts from the extension](#texts-from-the-extension)); texts in `src/content/stats.ts`; linked from the footer. A number not measured for a release says so, never 0.
- **Website privacy** and **legal notice:** about this website, not the extension (see [Privacy and security rules](#privacy-and-security-rules)).
- Not built yet, each a step of its own when the maintainer decides: **sync and storage locations** (the three kinds, the key and why to write it down, a second device with the comparison code, private lists and invitations, what syncs and what not, a short guide for the Tab-Bat server pointing to [server/README.md](../server/README.md)); **help and FAQ** (the help texts of `src/lib/i18n/messages/help.ts`, plus: Is it free? Does it work in Edge, Brave, Vivaldi? What happens to my tabs if I remove it? How do I move from Tabs Outliner? How do I report a bug?); **open source** (the repository, the licence in one plain sentence as in the README, [CONTRIBUTING.md](../CONTRIBUTING.md), [SECURITY.md](../SECURITY.md), how it is made); **changelog** (from [CHANGELOG.md](../CHANGELOG.md); versions before 1.0.0 need not be shown in full). A page that shows a text of the extension reads it as the privacy page does ([Texts from the extension](#texts-from-the-extension)).

### Sources

The website says nothing these documents do not say. When they change, the website follows in the same change.

| Topic                                            | Source in the repository                                                      |
| ------------------------------------------------ | ----------------------------------------------------------------------------- |
| What Tab-Bat can do                              | [docs/FEATURES.md](../docs/FEATURES.md)                                       |
| Privacy, permissions                             | [docs/PRIVACY.md](../docs/PRIVACY.md), [PRIVACY.de.md](../docs/PRIVACY.de.md) |
| Short description, licence, browsers and systems | [README.md](../README.md)                                                     |
| Changes per version                              | [CHANGELOG.md](../CHANGELOG.md)                                               |
| Help texts in both languages                     | `src/lib/i18n/messages/help.ts`                                               |
| Terms in both languages                          | [src/lib/i18n/GLOSSARY.md](../src/lib/i18n/GLOSSARY.md)                       |
| Store texts in both languages                    | [docs/store/](../docs/store/README.md)                                        |
| The Tab-Bat server                               | [server/README.md](../server/README.md)                                       |
| Name, icon                                       | [NOTICE](../NOTICE), [assets/icon.svg](../assets/icon.svg)                    |

Store links: Chrome https://chromewebstore.google.com/detail/tab-bat/ndoedkiidiahnjfdgijfabcjeccimnmk, Firefox https://addons.mozilla.org/firefox/addon/tab-bat/ (`src/lib/links.ts`; a store set to null shows as "not yet"). Supported: Chrome 116 or newer, Firefox 140 or newer; only these listings and the releases of the repository are Tab-Bat.

## Texts from the extension

The website shows some texts of the extension as they are, without a copy in git: `npm run texts` (`scripts/texts.mjs`) writes them into the website's sources before a build. The list and the rules are in [src/lib/website-texts.ts](../src/lib/website-texts.ts), with their tests; today these are the privacy policy in both languages, written to `src/content/privacy/en.md` and `de.md`, and the news of each milestone, written to `src/content/news.json` (git ignores them; never edit them). The privacy policy's first heading is dropped (the page writes its own), the links between the two point to their pages here, and other relative links to the file on GitHub at the commit they were read from.

The news are TypeScript, not Markdown: the script runs `news.ts` as it is at that commit, in a folder of its own with a stand-in for `defineMessages`, and keeps every milestone with news, newest first (`websiteNews`). The developer menu's sample news are in another file and never reach it. A milestone with nothing to show is left out; anything not in the shape of `news.ts` (also an import it gains) fails the build instead of showing less.

From which commit, set by `TEXTS_FROM`:

- not set: the working tree as it is (local builds, CI),
- `release`: the newest release tag `v*` (production: the website describes the version users can get, not what `main` already holds),
- a ref, such as `HEAD`: that commit (QA: the branch's own texts, the next version's).

A page that shows another text of the extension (FEATURES.md, the help, the changelog) adds it to `WEBSITE_TEXTS` there (the news are `WEBSITE_NEWS`), to `.gitignore` here and to the `paths` of `.github/workflows/website.yml` (a test compares those with the list). The glossary check reads the glossary and its exceptions from the working tree: a newer glossary only makes words stricter.

The statistics (`docs/stats/history.json`, one snapshot per release, written at each release by `scripts/stats.mjs`; [decision 0018](../docs/decisions/0018-tests-tooling.md)) are checked by the same script and written to `src/content/stats/history.json` (ignored by git), always from the working tree, never from a tag: the history holds only released versions, and the tags made before it have none.

## Stack

- Astro (static output), TypeScript strict, plain CSS with custom properties. No UI framework, no CSS framework.
- nginx (unprivileged image, port 8080) serves `dist/`. No server-side code besides nginx.

## Languages and addresses

- Every page exists in English and German under `/en/…` and `/de/…` with slugs in its own language. `src/i18n/routes.ts` is the one place that knows the addresses: add a page there first, then one file per language in `src/pages/<lang>/` named like the slug. The page files are thin; the content is a component in `src/components/` that takes `lang`.
- Words: `npm run glossary:check` (`scripts/glossary-check.mjs`) checks every built page against the extension's glossary, with the rules of its own test (`src/lib/i18n/terms.test.ts`) and its exceptions (`src/lib/i18n/glossary-exceptions.json`). Exceptions that occur on the website alone go into the script's own list, each with its reason; one no page uses any more fails the check. The privacy pages are left out: their text is the extension's.
- Shared interface texts are in `src/i18n/ui.ts`, always in both languages. The home page's texts are in `src/content/home.ts`, the features page's in `src/content/features.ts`, both languages side by side.
- The layout writes `canonical` and `hreflang` (en, de, x-default) from the route; the language switch links to the same page in the other language.
- Language choice: only `/` redirects, in nginx, by the first language of `Accept-Language` (German to `/de/`, everything else to `/en/`, 302 with `Vary`). No other address ever redirects by language, and there is no cookie and no script for it. `src/pages/index.astro` is a fallback for hosts without that redirect.
- `tab-bat.com` is the canonical host. `tab-bat.de` redirects to `https://tab-bat.com/de/…`, `www` to the bare host (`nginx/default.conf`).

## Privacy and security rules

- No cookies, no analytics, no fonts, scripts or embeds from other servers. Fonts and images are hosted on the site.
- No inline scripts or styles: the Content-Security-Policy in `nginx/security-headers.conf` allows only files from the site itself (`inlineStylesheets: 'never'`, `assetsInlineLimit: 0` in `astro.config.mjs`). A change that needs an exception changes the policy deliberately, not by adding `'unsafe-inline'`.
- A location in nginx with its own `add_header` must include `security-headers.conf` again, or it loses all of them.
- Two different privacy texts. Do not mix them:
  - `privacy` (`/en/privacy/`, `/de/datenschutz/`): the extension's privacy policy, which the store listings link to. Its text is the extension's, never written here.
  - `sitePrivacy`: the GDPR statement about this website (`src/components/SitePrivacyPage.astro`). It must stay true for the deployment: nginx logs no visitor addresses (`log_format no_addresses`), and the reverse proxy (Traefik) on the live server keeps no access log (its config has no `accessLog`, log level ERROR). If either changes, the statement changes. The hosting provider is named only as a category ("a hosting provider in Germany").
- `legalNotice` and `sitePrivacy` are `noindex` (`noindexRoutes` in `src/i18n/routes.ts`) and left out of the sitemap (`astro.config.mjs`). Keep both lists in step. They stay reachable from every page's footer, as the law requires; `robots.txt` must not block them, or search engines cannot see the `noindex`.

## Legal notice

The maintainer's name, address and email are never in a file of this repository, an issue, a commit message, a log or a build argument. `src/lib/imprint.ts` reads `IMPRINT_NAME`, `IMPRINT_STREET`, `IMPRINT_CITY` (postal code and city) and `IMPRINT_EMAIL` at build time:

- **Locally** from `.env` (copy `.env.example`; git ignores `.env`).
- **Deployed** from the secrets of the GitHub environments `qa` and `production`, which the workflow passes to the Docker build as build secrets (`RUN --mount=type=secret` in the `Dockerfile`), together with a hash of the values (`IMPRINT_HASH`) so that a changed legal notice misses the build cache. Build arguments would be written to the Actions log and into the image's history.
- A local image with the real legal notice: `set -a; . ./.env; set +a`, then `npm run texts` and `docker build --secret id=IMPRINT_NAME,env=IMPRINT_NAME --secret id=IMPRINT_STREET,env=IMPRINT_STREET --secret id=IMPRINT_CITY,env=IMPRINT_CITY --secret id=IMPRINT_EMAIL,env=IMPRINT_EMAIL --build-arg IMPRINT_HASH="$(sha256sum .env | cut -c1-64)" -t tab-bat.com .`.

Without them the legal notice shows a placeholder. The live website is never built without them: production sets `REQUIRE_IMPRINT=true`, and the build fails on a missing value. The country is not a variable: the operator lives in Germany, and the pages write it in their language. The email address is never in the HTML as plain text (`src/components/Email.astro`).

A website run from Germany needs a legal notice and a privacy statement of its own (what the hosting stores, any third-party resources, cookies); this is not legal advice, and the maintainer checks what applies.

## Screenshots

From the real extension, never mock-ups and never anyone's real tree. `npm run screenshots:website` in the repository root (after `npm run browsers:install` there) builds Tab-Bat, fills a fresh test profile with the sample tree of the store pictures (real public pages, sample names) and writes Tab-Bat's own views, without caption, background or browser frame, as PNG straight into `src/assets/screenshots/<lang>/<theme>/`, for `en` and `de` and the themes `light` and `dark`, at device pixel ratio 2. Commit the new pictures with the change that needed them. For more or other pictures, extend `scripts/screenshots/` there (the sample in `sample.mjs`, this output in `website.mjs`).

| Name               | Size (pixels)   | What it shows                                                                                                         |
| ------------------ | --------------- | --------------------------------------------------------------------------------------------------------------------- |
| `tree`             | 840×1440        | The sample tree: three open windows (one named, one a favorite), a section and saved windows.                         |
| `saved`            | 840×1440        | The same with the first two open windows folded, so that the saved windows below show.                                |
| `search`           | 840×1440        | The search for "bat", its hits marked within the whole tree.                                                          |
| `quick-list`       | 720×about 666   | The quick list at the toolbar icon on its own: favorites, open and named closed windows.                              |
| `lists`            | 840×1440        | Three lists ("Home" folded, "Work", the private "Health") and another device's tree below.                            |
| `many-tabs`        | 840×1440        | 450 windows with 6000 tabs, all folded, with the counter at the top.                                                  |
| `side-panel`       | 720×1440        | The tree in the browser's side panel, scrolled to the window it is in (the Wikipedia window).                         |
| `settings`         | 2200×about 1714 | The settings page "Settings" with its navigation and the section "Appearance" open, cut below its last whole setting. |
| `setup`            | 840×1440        | The setup's first step, at the top of the tree as after installing.                                                   |
| `setup-finish`     | 840×1440        | The setup's last step, "Ready", with its hints (the Tabs Outliner import first).                                      |
| `context-menu`     | 840×1720        | The context menu of an open tab (a Wikipedia page).                                                                   |
| `window-menu`      | 840×1720        | The context menu of the saved window "Recipes".                                                                       |
| `backups`          | 840×1440        | The dialog of the automatic backups (⋯ → "Automatic backups …").                                                      |
| `clean-up`         | 840×1440        | The clean-up of old tabs (⋯ → "Clean up …"): the sample's tabs carry dates of last use for it.                        |
| `storage-location` | 1600×1360       | The section "Storage location" of the settings page "Data and devices", with nothing connected.                       |

The quick list and the settings are cut to their content, so their height varies a little with the language. The pictures show Chrome's rendering; Firefox looks the same.

`src/components/Screenshot.astro` shows one by name in the reader's language, picks light or dark by the reader's color scheme (`<picture>` with `prefers-color-scheme`, no script), at half its pixel width, as AVIF or WebP with PNG as fallback. Write an alt text per language that says what the picture shows.

## Share previews and icons

`npm run render:images` (`scripts/render-images.mjs`) renders `public/og-en.png`, `og-de.png` (1200×630, the claim beside the real tree screenshot), `apple-touch-icon.png` and `favicon-96.png` (Google wants a multiple of 48 px) from `public/icon.svg`, with the test Chrome of the repository root. Run it after new screenshots or a new claim and commit the PNGs. The home page also carries schema.org data (`SoftwareApplication`, in `HomePage.astro`): only certain facts, never ratings or user numbers.

## Design

- Direction "Tree" (`src/styles/global.css`): the page borrows from the extension's tree. Group headings are pills like window names (`.pill`), their points hang on dotted tree lines (`.tree`), what does not exist yet is dashed like a saved window (`.btn--soon`, `.notice`), small labels are monospace (`.label`).
- Colors are custom properties with a light and a dark set that follow the system setting. Change both sets together and keep text contrast at WCAG AA. There is no theme switch (it would need a script and storage).
- System fonts only. No web fonts.
- The header links to pages of their own where they exist (Features, What is new, Privacy) and to home page sections otherwise (Sync, Download); `aria-current="page"` marks the current one.
- External links (`href` starting with `http`) get a ↗ from CSS, read by screen readers as "external site" / "externe Seite" (`global.css`). They open in the same tab, never `target="_blank"`: the reader chooses. Internal links stay relative so they do not get the arrow.
- Text pages (`.prose`): on narrow screens table rows stack as blocks; the stacked second column is labeled "Browser:" for the permission table of the privacy policy. Revisit when another table appears.

## Quality bar

A change must not fall below it; re-check before larger changes of the pages:

- Lighthouse (mobile and desktop, on the live site): 100 for performance, accessibility and best practices. SEO loses points only on the test server, by its `noindex`.
- axe-core (WCAG 2.2 AA and best practice) on every page, light and dark, 1280 and 375 px wide: no violations.
- By hand: keyboard order and visible focus, the skip link, no horizontal scrolling at 320 px with text at 200 %, Windows forced colors.
- The tools run from a scratch folder, not from this repository (`npm i lighthouse axe-core` there, Chrome from the repository's `.browsers/`).

## Deployment

How and when: [decision 0022](../docs/decisions/0022-website.md) and `.github/workflows/website.yml`. In short: QA (the test server, environment `qa`) from a push to a release branch that changes the website or a text it shows, or by hand from any branch, tagged `qa`; production (environment `production`, approved by the maintainer) from `main`, tagged `latest`, with the extension's texts from the newest release tag; both also tagged `sha-<commit>`. The checks run in CI (`.github/workflows/ci.yml`, job "Website"), also for pull requests from forks, without any secret.

- Dockhand deploys the image behind Traefik; TLS and HSTS belong to Traefik. The container listens on 8080 and answers `/healthz`. The compose files live in the maintainer's infrastructure repository, outside this one.
- Host redirects: Traefik sends `www.tab-bat.com` to `tab-bat.com`; `tab-bat.de` and `www.tab-bat.de` must reach nginx unchanged, which sends them to `https://tab-bat.com/de/…`. A Traefik redirect of `tab-bat.de` to `tab-bat.com/` would lose the language.
- Every host name but `tab-bat.com` answers with `X-Robots-Tag: noindex, nofollow` and a `robots.txt` with `Disallow: /` (`nginx/default.conf`, maps `$robots_tag` and `$robots_txt`), so the test server stays out of search engines and away from crawlers that follow `robots.txt`. It is still reachable for anyone with the address; to close it completely, put HTTP basic auth on it in Traefik.
- Dependabot proposes updates of the packages and the base images weekly (`.github/dependabot.yml`); TypeScript 7 is held back until `@astrojs/check` accepts it.
- The website has no version number and no changelog of its own; the history of `website/` is enough.
