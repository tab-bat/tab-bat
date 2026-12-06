# 0018. Tests and tooling

The test layers (unit, component, browser in Chrome and Firefox) and the static checks.

## Context

Unit tests alone did not catch everything: several data loss and privacy bugs were found only by reviews, and deliberate mutations left the suite green. What a component does with a click, a key or a dialog was covered only by the type check and a few browser flows, and nothing ran the Firefox build before a release, although Firefox differs exactly where mistakes happened before.

## Decisions

### Unit tests and checks

- Unit tests (Vitest) for all logic; regression tests must fail without their fix. Merge and order algorithms have randomized property tests that assert convergence and that nothing is lost.
- Type-aware ESLint for selected rules (floating promises, misused promises, exhaustive switches, awaiting non-promises), `knip` without findings, `svelte-check`, Prettier. Coverage is measured (`npm run coverage`).
- No `any`, no `@ts-ignore`, every silent `catch` says why.
- The checks in `docs/RELEASING.md` run before every release; the browser tests for larger changes.

### Component tests

- Components with behavior are tested with `@testing-library/svelte` in happy-dom, in files named `*.component.test.ts`, in their own Vitest project (`components` in `vitest.config.ts`); all other tests stay in Node (`unit`). `npx vitest run` and `npm run coverage` run both.
- A test renders the real component with a real `TreeClient` behind a fake connection to the background (`connectedView` in `src/test/view.ts`) and asserts what the user sees and what the view sends, not the component's inner state. A component with a question, an edit field or a keyboard path gets a component test next to it.
- What happy-dom does not do (layout, scrolling, drag and drop with real positions, `<details>` opening on a click, canvas pixels, focus moving with Tab) stays with the browser tests.

### Browser tests

- Browser tests (`npm run test:browser`, puppeteer with the headless test Chrome from `.browsers/`) cover restarts, a sleeping service worker, private windows, event sequences and several devices. Known open bugs run as `todo`. The everyday browser is never used.
- A Firefox smoke flow (`tests/browser/firefox.test.mjs`) runs in the headless test Firefox over WebDriver BiDi, the extension installed as a temporary add-on: a window and its tab appear in the tree, a private window is shown but stored nowhere, and the tree survives a restart. It is skipped, with the reason said, when no test Firefox is installed. `npm run test:browser` builds both browsers.
- The test profile (`tests/browser/firefox.mjs`) sets what the flow needs, only for that profile: `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` to open the extension's pages, a fixed internal id (`extensions.webextensions.uuids`), `keepStorageOnUninstall` and `keepUuidOnUninstall` so the data outlasts the temporary add-on, and access to private windows. The add-on is installed again after each start, so a restart there also runs what `runtime.onInstalled` does; what depends on that difference stays untested in Firefox. Further Firefox flows use the same session (`launchFirefox`).
- 2026-12-04 (#176): what runs only in Firefox, or differently there, has its own flows in the test Firefox, one file per topic (`tests/browser/firefox-*.test.mjs`: containers, the data consent with WebDAV and the Tab-Bat server, the menus, the sidebar, private windows, settings), with their helpers in `firefox.mjs`. Through the same `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS`, BiDi also runs scripts in Firefox's own windows (`browser.xhtml`, `moz:scope: "chrome"`): the menu on a page, opened with a real right-click (headless too, `menus.onShown` fires), is read there as Firefox shows it; the menu of the tab strip, which BiDi has no pointer for, is opened and clicked there; the sidebar is opened there and its page read through `extension.getViews`. A permission prompt cannot be answered: the profile pref `extensions.webextOptionalPermissionPrompts: false` (`GRANT_WITHOUT_PROMPT`) makes Firefox grant what a click asks for, so a test sees the request, its click and what Firefox then holds, never the prompt; a request without a click is still refused. Optional permissions written into the profile's `extension-preferences.json` hold for API permissions (`cookies`), not for origins, which Tab-Bat gives back at a new session's start when no setting needs them. Rejected: answering the prompt through Firefox's own window (its markup changes between versions, and the outcome is the same); a separate WebDriver client for Firefox's own windows (puppeteer's BiDi connection already sends any command).

### Project statistics (2026-12-04, #196)

- Tests per kind, coverage, guards, code per area and project numbers are counted by our own script (`scripts/stats.mjs`, rules in `src/lib/stats.ts`) from the reports the checks already write, not by a service: CI keeps them as an artifact of each run on `main`, and each release adds its snapshot to `docs/stats/history.json`, which the README's line and the website's page "Statistics" show. A number that a run did not measure in full (a report missing, a test run of only some files) is recorded as missing, never estimated.
- The website reads the history from the working tree, not from the newest tag as it reads the texts ([0022](0022-website.md)): it holds only released versions, and the tags made before it have no history.

## Rejected alternatives

- The full type-checked ESLint rule set: the rest found nothing real.
- GitHub's own coverage view for the statistics: a paid feature, and it would make the numbers depend on a service instead of the repository.
- Vitest's browser mode for component tests: a new dependency (Playwright or WebdriverIO) with a browser of its own and a second way of starting tests next to puppeteer. It can still be added later as a third project for what happy-dom cannot show.
