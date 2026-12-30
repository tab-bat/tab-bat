/* global chrome -- code run in the extension pages */
// A window Tab-Bat closes while one of its pages asks before it is left ("Leave site?"), in
// Chrome (`stays-open.test.mjs`) and Firefox (`firefox-stays-open.test.mjs`): the user stays, and
// the window is in the tree again as it was; meanwhile Tab-Bat goes on.
import assert from 'node:assert/strict';
import { descendants, waitFor } from './lib.mjs';

const TIME = { timeout: 15000 };

const windowEntry = async (s, windowId) =>
  (await s.viewNodes()).find((n) => n.type === 'window' && n.chromeWindowId === windowId);

/** The addresses of the tabs in an entry that are open in the browser. */
const openIn = async (s, id) =>
  descendants(await s.viewNodes(), id)
    .filter((n) => n.type === 'tab' && n.chromeTabId !== null)
    .map((n) => n.url)
    .sort();

/** A window with two pages; the first asks before it is left, once a user was in it. */
export async function askingWindow(s, pages, name) {
  const urls = [pages.url(`${name}-asks`), pages.url(`${name}-other`)];
  const windowId = await s.run(async (url) => (await chrome.windows.create({ url })).id, urls);
  const page = await waitFor(async () => {
    for (const one of await s.browser.pages()) if (one.url() === urls[0]) return one;
    return undefined;
  });
  await waitFor(() => page.evaluate(() => document.readyState === 'complete'));
  await page.evaluate(() =>
    addEventListener('beforeunload', (event) => {
      event.preventDefault();
      event.returnValue = 'stay?';
    }),
  );
  const asked = new Promise((resolve) => page.once('dialog', resolve));
  await page.bringToFront();
  await page.click('h1');
  const entry = await waitFor(async () => {
    const node = await windowEntry(s, windowId);
    return node && (await openIn(s, node.id)).length === 2 ? node : undefined;
  });
  return { windowId, entry: entry.id, urls: [...urls].sort(), asked };
}

const isOpen = (s, windowId) =>
  s.run(
    (id) =>
      chrome.windows.get(id).then(
        () => true,
        () => false,
      ),
    windowId,
  );

/** The window is in the tree again under its entry, with its pages. */
export const backAgain = (s, { windowId, entry, urls }) =>
  waitFor(async () => {
    const node = await windowEntry(s, windowId);
    if (!node) return false;
    assert.equal(node.id, entry, 'under its entry, not as a new window');
    // The test's own page may have opened in it too.
    const open = await openIn(s, entry);
    return urls.every((url) => open.includes(url)) ? node : false;
  }, TIME);

export async function staysOpen(t, s, pages) {
  await t.test('closed and kept, the question open: Tab-Bat goes on, then "Stay"', async () => {
    const window = await askingWindow(s, pages, 'keep');
    await s.send({ type: 'save-close', nodeId: window.entry });
    const dialog = await window.asked;
    // Not answered yet: what happens elsewhere reaches the tree all the same.
    const other = await s.run(
      async (url) => (await chrome.windows.create({ url })).id,
      pages.url('meanwhile'),
    );
    await waitFor(() => windowEntry(s, other), TIME);
    await dialog.dismiss();
    assert.equal(await isOpen(s, window.windowId), true, 'the user stays');
    await backAgain(s, window);
    // Followed again.
    const late = pages.url('keep-late');
    await s.run((id, url) => chrome.tabs.create({ windowId: id, url }), window.windowId, late);
    await waitFor(async () => (await openIn(s, window.entry)).includes(late));
  });

  for (const [way, message] of [
    ['deleted', (id) => ({ type: 'delete', nodeId: id })],
    ['moved to the archive', (id) => ({ type: 'move-to-archive', nodeIds: [id] })],
  ]) {
    await t.test(`${way}, then "Stay": in the tree again as it was`, async () => {
      const window = await askingWindow(s, pages, way.replaceAll(' ', '-'));
      await s.send({ type: 'rename', nodeId: window.entry, name: `Named ${way}` });
      await s.send(message(window.entry));
      await (await window.asked).dismiss();
      const node = await backAgain(s, window);
      assert.equal(node.name, `Named ${way}`);
      assert.equal(node.archivedAt, undefined);
    });
  }

  await t.test(
    'undo while the question is open, then "Stay": the same window, no second',
    async () => {
      const window = await askingWindow(s, pages, 'undo');
      await s.send({ type: 'delete', nodeId: window.entry });
      const dialog = await window.asked;
      await s.send({ type: 'undo' });
      await backAgain(s, window);
      await dialog.dismiss();
      const copies = await s.run(
        async (url) => (await chrome.tabs.query({})).filter((tab) => tab.url === url).length,
        window.urls[1],
      );
      assert.equal(copies, 1);
    },
  );

  await t.test('closed and kept, "Leave" only after it came back: saved, no archive', async () => {
    const window = await askingWindow(s, pages, 'leave');
    await s.send({ type: 'save-close', nodeId: window.entry });
    const dialog = await window.asked;
    await backAgain(s, window);
    await dialog.accept();
    await waitFor(async () => !(await isOpen(s, window.windowId)));
    const saved = await waitFor(async () => {
      const node = (await s.viewNodes()).find((n) => n.id === window.entry);
      return node?.chromeWindowId === null ? node : undefined;
    }, TIME);
    assert.equal(saved.archivedAt, undefined);
    assert.equal(saved.closingSince, undefined);
    const tabs = descendants(await s.viewNodes(), window.entry).filter((n) => n.type === 'tab');
    assert.deepEqual(tabs.map((n) => n.url).sort(), window.urls);
  });

  await t.test('all windows closed: only the one that stays comes back', async () => {
    const window = await askingWindow(s, pages, 'all');
    const other = await s.run(
      async (url) => (await chrome.windows.create({ url })).id,
      pages.url('all-goes'),
    );
    const gone = (await waitFor(() => windowEntry(s, other))).id;
    await s.send({ type: 'save-close-all' });
    await (await window.asked).dismiss();
    // The page the test asks from closed with its window: a new one opens.
    s.page = undefined;
    await backAgain(s, window);
    const node = (await s.viewNodes()).find((n) => n.id === gone);
    assert.equal(node?.chromeWindowId, null);
    assert.equal(await isOpen(s, other), false);
  });
}
