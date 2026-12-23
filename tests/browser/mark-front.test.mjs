// Labs "Tab by tab: the reading mark follows the active tab" in Chrome (`mark-front.mjs`; the
// same in Firefox in `firefox.test.mjs`).
// covers: src/lib/tree/reading-mark.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionCopy, launch, pageServer, removeTempDirs, tempDir } from './lib.mjs';
import { markFollowsFront } from './mark-front.mjs';

let pages;
let s;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.setStorage({ language: 'en' });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

test('the reading mark follows the tab in front and stays there when the window closes', async () => {
  await markFollowsFront(s, (name) => pages.url(name), 'chrome');
  assert.deepEqual(s.errors, []);
});
