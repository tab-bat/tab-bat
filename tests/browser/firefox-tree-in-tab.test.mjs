// Tab-Bat's page as a tab of a normal window (see `tree-in-tab.mjs`), in Firefox.
// covers: src/lib/tree-window.ts, src/lib/background/browser-events.ts
import { after, before, test } from 'node:test';
import { pageServer, removeTempDirs } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';
import { treeInTab } from './tree-in-tab.mjs';

let pages;
let s;
const skip = firefoxSkip();

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
  s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

test('Firefox: Tab-Bat’s page as a tab of a normal window', { timeout: 120000, skip }, (t) =>
  treeInTab(t, s, pages),
);
