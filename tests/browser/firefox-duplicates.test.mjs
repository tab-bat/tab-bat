// "Find duplicate tabs …" of one window (see `duplicates.mjs`), in Firefox. Skipped without a
// test Firefox on a developer's machine; on CI that fails.
// covers: src/lib/tree/duplicates.ts, src/entrypoints/tree/Cleanup.svelte
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { pageServer, removeTempDirs } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';
import { duplicatesOfOneWindow } from './duplicates.mjs';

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

test('Firefox: the duplicate tabs of one window', { timeout: 120000, skip }, async (t) => {
  await duplicatesOfOneWindow(t, s, pages);
  assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
});
