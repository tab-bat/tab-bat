# 0062. Supported: Chrome and Firefox; other Chromium browsers by the APIs they have

Status: accepted; adds to [0033](0033-browser-support.md)

## Context

The README named no supported browsers, and FEATURES said "Chrome (and Chromium browsers)". Edge, Brave, Vivaldi and Opera install the Chrome version, but some lack APIs Chrome has (the side panel, split view). Nobody runs Tab-Bat on a Mac or on Linux before a release; CI runs the unit tests on Linux and Windows (macOS for tags) and the browser tests in headless Chrome on Linux.

## Decision

- Supported and tested: Chrome and Firefox. Edge, Brave, Vivaldi and Opera "should work, not tested". macOS and Linux are checked by the automatic tests only. The README's "Browsers and systems" table says so and is updated when that changes.
- What a Chromium browser offers is decided by the APIs present (`browserFeatures` in `src/lib/platform.ts`), never by its name or by "not Firefox". A missing feature is left out (split view in the context menu) or says that it is missing (the side panel shortcut opens the tree window with a notice). One exception: whether the browser hands out the icons of pages (`hasFaviconStore`) is decided by the build (Chrome or Firefox), because the `_favicon` address cannot be asked for beforehand; it is still not decided by a browser's name, every Chromium browser gets the Chrome build's answer.
- Edge as a listing of its own (Edge Add-ons) is a later step, after the first store versions.

## Consequences

- A feature that uses an API only Chrome has checks for it in `browserFeatures` and names what happens without it.
