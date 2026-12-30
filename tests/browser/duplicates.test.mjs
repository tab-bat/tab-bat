// "Find duplicate tabs …" of one window (see `duplicates.mjs`), in Chrome.
// covers: src/lib/tree/duplicates.ts, src/entrypoints/tree/Cleanup.svelte
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionCopy, launch, pageServer, removeTempDirs, tempDir } from './lib.mjs';
import { duplicatesOfOneWindow } from './duplicates.mjs';

let pages;
let s;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

test('Chrome: the duplicate tabs of one window', { timeout: 120000 }, async (t) => {
  await duplicatesOfOneWindow(t, s, pages);
  assert.deepEqual(s.errors, []);
});
