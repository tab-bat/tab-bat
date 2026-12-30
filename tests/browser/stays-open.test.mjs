// A window Tab-Bat closes that stays open as a page asks (see `stays-open.mjs`), in Chrome.
// covers: src/lib/tree/still-open.ts, src/lib/tree/sync.ts, src/lib/background/browser-io.ts
import { after, before, test } from 'node:test';
import { extensionCopy, launch, pageServer, removeTempDirs, tempDir } from './lib.mjs';
import { staysOpen } from './stays-open.mjs';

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

test('Chrome: a window that stays open as a page asks', { timeout: 120000 }, (t) =>
  staysOpen(t, s, pages),
);
