// A window Tab-Bat closes that stays open as a page asks (see `stays-open.mjs`), in Firefox.
// covers: src/lib/tree/still-open.ts, src/lib/tree/sync.ts, src/lib/background/browser-io.ts
import { after, before, test } from 'node:test';
import { pageServer, removeTempDirs } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';
import { staysOpen } from './stays-open.mjs';

let pages;
let s;
const skip = firefoxSkip();

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
  s = await launchFirefox({
    profile: firefoxProfile(),
    extension: firefoxExtensionCopy(),
    // The test driver switches the question off.
    prefs: { 'dom.disable_beforeunload': false },
  });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

test('Firefox: a window that stays open as a page asks', { timeout: 120000, skip }, (t) =>
  staysOpen(t, s, pages),
);
