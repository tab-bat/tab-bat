/* global chrome -- code run in the extension pages */
// Tab-Bat's page as a tab of a normal window, in Chrome (`tree-in-tab.test.mjs`) and Firefox
// (`firefox-tree-in-tab.test.mjs`): the Tab-Bat window opens as its own popup window, and the
// normal window stays in the tree with its other tabs.
import assert from 'node:assert/strict';
import { descendants, inArchive, waitFor } from './lib.mjs';

/** The entry of a browser window, once it is there. */
const windowEntry = async (s, windowId) =>
  (await s.viewNodes()).find((n) => n.type === 'window' && n.chromeWindowId === windowId);

/** The tabs in an entry (Chrome nests the second tab of a new window below the first). */
const tabsIn = async (s, id) => descendants(await s.nodes(), id).filter((n) => n.type === 'tab');

/** The browser's windows with the addresses of their tabs. */
export const browserWindows = (s) =>
  s.run(() =>
    chrome.windows.getAll({ populate: true }).then((all) =>
      all.map((w) => ({
        id: w.id,
        type: w.type,
        urls: w.tabs.map((tab) => tab.url || tab.pendingUrl),
      })),
    ),
  );

/** Asks for the Tab-Bat window as the toolbar button does; gives the popup that shows it. */
export async function askForTree(s) {
  await s.send({ type: 'show-in-tree' });
  const tree = `${s.base}/tree.html`;
  const popup = await waitFor(async () =>
    (await browserWindows(s)).find((w) => w.type === 'popup' && w.urls[0]?.startsWith(tree)),
  );
  return popup.id;
}

export async function treeInTab(t, s, pages) {
  const treeUrl = `${s.base}/tree.html`;
  let windowId;
  let entry;
  let tabs;

  await t.test(
    'the window keeps its entry and its tabs when the Tab-Bat window opens',
    async () => {
      // None open: the one that may have come with the start would be brought up instead.
      const open = await askForTree(s);
      await s.run((id) => chrome.windows.remove(id), open);
      await waitFor(async () => !(await browserWindows(s)).some((w) => w.id === open));
      const made = await s.run(
        async (urls, tree, settings) => {
          const w = await chrome.windows.create({ url: urls });
          await chrome.tabs.create({ windowId: w.id, url: tree, index: 1 });
          await chrome.tabs.create({ windowId: w.id, url: settings });
          return w.id;
        },
        [pages.url('in-a'), pages.url('in-b')],
        treeUrl,
        `${s.base}/options.html#lists`,
      );
      windowId = made;
      // The settings page is a tab as any other; Tab-Bat's own page is none of the tree.
      const before = await waitFor(async () => {
        const node = await windowEntry(s, windowId);
        const children = node && (await tabsIn(s, node.id));
        return children?.length === 3 && !children.some((n) => n.url.startsWith(treeUrl))
          ? { node, children }
          : undefined;
      });
      entry = before.node.id;
      tabs = before.children.map((n) => n.id);

      const popup = await askForTree(s);
      assert.notEqual(popup, windowId);
      // The background has handled that the tree window is known: its answer comes after it.
      await s.diagnostics();
      const after = await windowEntry(s, windowId);
      assert.equal(after?.id, entry, 'the window has its entry');
      assert.deepEqual(
        (await tabsIn(s, entry)).map((n) => n.id),
        tabs,
      );
    },
  );

  await t.test('a tab opened there afterwards gets its entry', async () => {
    await s.run(
      (id, url) => chrome.tabs.create({ windowId: id, url }),
      windowId,
      pages.url('in-c'),
    );
    await waitFor(async () => (await tabsIn(s, entry)).some((n) => n.url === pages.url('in-c')));
  });

  await t.test('asked for again: the same popup, no second one', async () => {
    const first = await askForTree(s);
    const again = await askForTree(s);
    assert.equal(again, first);
    const popups = (await browserWindows(s)).filter((w) => w.type === 'popup');
    assert.equal(popups.length, 1);
  });

  await t.test('moved into another window, then alone in its window: both stay right', async () => {
    const other = await s.run(
      async (url) => (await chrome.windows.create({ url })).id,
      pages.url('in-d'),
    );
    const otherEntry = (await waitFor(() => windowEntry(s, other))).id;
    const tab = await s.run(
      async (id, tree) =>
        (await chrome.tabs.query({ windowId: id })).find((one) => one.url.startsWith(tree)).id,
      windowId,
      treeUrl,
    );
    await s.run((id, to) => chrome.tabs.move(id, { windowId: to, index: -1 }), tab, other);
    await askForTree(s);
    await s.diagnostics();
    assert.equal((await windowEntry(s, windowId))?.id, entry);
    assert.equal((await windowEntry(s, other))?.id, otherEntry);
    // Its last other tab closes: only Tab-Bat's page is left in a normal window.
    await s.run(
      async (id, tree) => {
        const all = await chrome.tabs.query({ windowId: id });
        await chrome.tabs.remove(
          all.filter((one) => !one.url.startsWith(tree)).map((one) => one.id),
        );
      },
      other,
      treeUrl,
    );
    await askForTree(s);
    const types = (await browserWindows(s)).filter((w) =>
      w.urls.some((u) => u.startsWith(treeUrl)),
    );
    assert.deepEqual(types.map((w) => w.type).sort(), ['normal', 'popup']);
    // A page opened beside it is followed.
    await s.run((id, url) => chrome.tabs.create({ windowId: id, url }), other, pages.url('in-e'));
    await waitFor(async () => {
      const node = await windowEntry(s, other);
      return node && (await tabsIn(s, node.id)).some((n) => n.url === pages.url('in-e'));
    });
    await s.run((id) => chrome.windows.remove(id), other);
  });

  await t.test('closed, the window goes to the archive with its tabs', async () => {
    await s.run((id) => chrome.windows.remove(id), windowId);
    await inArchive(s, entry, 20000);
    const urls = (await tabsIn(s, entry)).map((n) => n.url);
    for (const name of ['in-a', 'in-b', 'in-c']) assert.ok(urls.includes(pages.url(name)), name);
  });
}
