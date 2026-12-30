// A window Tab-Bat closes that stays open as a page asks (see `stays-open.mjs`), in Chrome.
// covers: src/lib/tree/still-open.ts, src/lib/tree/sync.ts, src/lib/background/browser-io.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  descendants,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  tempDir,
  waitFor,
} from './lib.mjs';
import { askingWindow, backAgain, staysOpen } from './stays-open.mjs';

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

test(
  'Chrome: deleted, "Stay", then the browser quits: the entry is there again',
  { timeout: 120000 },
  async () => {
    const profile = tempDir('profile');
    const extension = extensionCopy();
    let one = await launch({ profile, extension, restore: true });
    try {
      const window = await askingWindow(one, pages, 'quit');
      await one.send({ type: 'rename', nodeId: window.entry, name: 'Taxes' });
      await one.send({ type: 'delete', nodeId: window.entry });
      await (await window.asked).dismiss();
      await backAgain(one, window);
      // Asked again as the browser quits: left this time.
      for (const page of await one.browser.pages()) {
        page.on('dialog', (dialog) => dialog.accept().catch(() => undefined));
      }
      await one.close();

      one = await launch({ profile, extension, restore: true, asStarted: true });
      const node = await waitFor(
        async () => (await one.viewNodes()).find((n) => n.id === window.entry),
        { timeout: 20000 },
      );
      assert.equal(node.name, 'Taxes');
      const urls = descendants(await one.viewNodes(), window.entry).map((n) => n.url);
      for (const url of window.urls) assert.ok(urls.includes(url), url);
    } finally {
      await one.close();
    }
  },
);
