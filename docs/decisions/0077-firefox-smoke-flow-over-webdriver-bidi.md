# 0077. A Firefox smoke flow over WebDriver BiDi, the extension as a temporary add-on

Status: accepted; adds to [0034](0034-tests-and-tooling.md)

## Context

The browser tests drove only Chrome. Firefox differs exactly where mistakes happened before (the tree window first reported as an empty tab, `tabs.group`, `windows.onBoundsChanged`, access to private windows), and nothing ran the Firefox build before a release. puppeteer drives Firefox over WebDriver BiDi, which can install an add-on (`webExtension.install`, as a temporary add-on), but by default refuses to open a `moz-extension://` page, and a temporary add-on is removed when Firefox quits.

## Decision

- One smoke flow runs in the headless test Firefox from `.browsers/` (`tests/browser/firefox.test.mjs`): a window and its tab appear in the tree, a private window is shown but stored nowhere, and after a restart the tree is still there. It is skipped, with the reason said, when no test Firefox is installed. `npm run test:browser` builds both browsers.
- What the test profile needs (`tests/browser/firefox.mjs`): Firefox starts with `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1`, so that WebDriver BiDi may open the extension's pages; a fixed internal id for the add-on (`extensions.webextensions.uuids`), so that its pages and IndexedDB keep their address; `keepStorageOnUninstall` and `keepUuidOnUninstall`, so that the data outlasts the removal of the temporary add-on at quitting; access to private windows written into the new profile's `extension-preferences.json`, as when the user allows it. The add-on is installed again after each start.
- Firefox does not report to WebDriver BiDi that an extension page finished loading; the test asks the page until it answers from that address.

## Consequences

- A restart in this flow installs the add-on again, which a store installation does not do: the start after it also runs what `runtime.onInstalled` does, unlike a plain restart. What depends on that difference stays untested in Firefox.
- Further Firefox flows (undo, sync, the tree window as an empty tab) can use the same session (`launchFirefox`), as the Chrome flows use `launch`.
- The everyday Firefox is never used; the switches above are set only for the temporary test profile.
