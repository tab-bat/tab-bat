/* global chrome -- code run in the extension pages */
// Investigation: the events Firefox sends for a pinned tab when it or its window closes.
import { after, before, test } from 'node:test';
import { pageServer, removeTempDirs, sleep } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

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

const cases = [
  ['windows.remove, 1 pinned only', 1, 0, 'window'],
  ['windows.remove, 2 pinned + 1', 2, 1, 'window'],
  ['tabs.remove of the pinned tab beside 1 other', 1, 1, 'tab'],
];

test('Firefox: pinned tabs on close', { timeout: 120000, skip }, async (t) => {
  for (const [name, pinned, plain, how] of cases) {
    await t.test(name, async () => {
      const urls = [];
      for (let i = 0; i < pinned + plain; i++) urls.push(pages.url(`p${i}`));
      const ev = await s.run(
        async (urls, pinned, how) => {
          const w = await chrome.windows.create({ url: urls });
          const tabs = await chrome.tabs.query({ windowId: w.id });
          for (let i = 0; i < pinned; i++) await chrome.tabs.update(tabs[i].id, { pinned: true });
          await new Promise((r) => setTimeout(r, 1000));
          const ev = [];
          const u = (id, info) => {
            if ('pinned' in info) ev.push(['updated', id, info.pinned]);
          };
          const r = (id, info) => ev.push(['removed', id, info.isWindowClosing]);
          chrome.tabs.onUpdated.addListener(u);
          chrome.tabs.onRemoved.addListener(r);
          if (how === 'window') await chrome.windows.remove(w.id);
          else await chrome.tabs.remove(tabs[0].id);
          await new Promise((r) => setTimeout(r, 1500));
          chrome.tabs.onUpdated.removeListener(u);
          chrome.tabs.onRemoved.removeListener(r);
          if (how !== 'window') await chrome.windows.remove(w.id);
          return ev;
        },
        urls,
        pinned,
        how,
      );
      console.log(JSON.stringify({ name, ev }));
      await sleep(500);
    });
  }
});
