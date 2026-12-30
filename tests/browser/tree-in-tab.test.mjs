// Tab-Bat's page as a tab of a normal window (see `tree-in-tab.mjs`), in Chrome.
// covers: src/lib/tree-window.ts, src/lib/background/browser-events.ts
/* global chrome -- code run in the extension pages */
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
import { askForTree, browserWindows, treeInTab } from './tree-in-tab.mjs';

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

test('Chrome: Tab-Bat’s page as a tab of a normal window', { timeout: 120000 }, (t) =>
  treeInTab(t, s, pages),
);

test(
  'Chrome: restored with the session, the window keeps its entry',
  { timeout: 120000 },
  async () => {
    const profile = tempDir('profile');
    const extension = extensionCopy();
    let one = await launch({ profile, extension, restore: true });
    try {
      const treeUrl = `${one.base}/tree.html`;
      const urls = ['back-a', 'back-b'].map((name) => pages.url(name));
      const windowId = await one.run(
        async (pagesOfIt, tree) => {
          const w = await chrome.windows.create({ url: pagesOfIt });
          await chrome.tabs.create({ windowId: w.id, url: tree, index: 1 });
          return w.id;
        },
        urls,
        treeUrl,
      );
      /** The entry of the open window with both pages. */
      const entryOf = async (session) => {
        const nodes = await session.viewNodes();
        return nodes.find((n) => {
          if (n.type !== 'window' || n.chromeWindowId === null) return false;
          const tabs = descendants(nodes, n.id).filter((d) => d.type === 'tab');
          // Headless Chrome does not bring every tab back; the entry has them all the same.
          const open = tabs.some((d) => d.chromeTabId !== null && urls.includes(d.url));
          return open && urls.every((url) => tabs.some((d) => d.url === url));
        });
      };
      const before = await waitFor(() => entryOf(one));
      assert.equal(before.chromeWindowId, windowId);
      await one.setStorage({ autostart: true });
      await one.close();

      one = await launch({ profile, extension, restore: true, asStarted: true });
      const back = await waitFor(() => entryOf(one), { timeout: 20000 });
      assert.equal(back.id, before.id, 'the same entry');
      const showing = async () =>
        (await browserWindows(one))
          .filter((w) => w.urls.some((url) => url.startsWith(treeUrl)))
          .map((w) => w.type)
          .sort();
      // "Open at start" is on, but the tab shows the tree already.
      await new Promise((resolve) => setTimeout(resolve, 3000));
      assert.deepEqual(await showing(), ['normal']);
      await askForTree(one);
      await one.diagnostics();
      assert.equal((await entryOf(one))?.id, before.id, 'and it stays');
      assert.deepEqual(await showing(), ['normal', 'popup']);
    } finally {
      await one.close();
    }
  },
);
