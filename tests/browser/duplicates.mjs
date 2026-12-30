/* global chrome -- code run in the extension pages */
// "Find duplicate tabs …" of a window, as the tests for Chrome (`duplicates.test.mjs`) and
// Firefox (`firefox-duplicates.test.mjs`) share it: the dialog looks only in that window, the
// extra tab closes in the browser, the copy in another window stays, one undo opens it again.
// A page that asks before it is left stays open, and is in the tree again.
import assert from 'node:assert/strict';
import { descendants, waitFor } from './lib.mjs';

const TIME = { timeout: 15000 };
const DIALOG = 'dialog[aria-labelledby="cleanup-title"][open]';

/** The addresses open in a browser window, in their order. */
const openIn = (s, windowId) =>
  s.run(
    (id) => chrome.tabs.query({ windowId: id }).then((tabs) => tabs.map((t) => t.url)),
    windowId,
  );

/** A window with these pages; its entry, once all of them are in the tree. */
async function windowWith(s, urls) {
  const windowId = await s.run(async (url) => (await chrome.windows.create({ url })).id, urls);
  const entry = await waitFor(async () => {
    const nodes = await s.nodes();
    const node = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    const tabs = node ? descendants(nodes, node.id).filter((n) => n.type === 'tab') : [];
    return tabs.length === urls.length && tabs.every((n, i) => n.url === urls[i])
      ? node.id
      : undefined;
  }, TIME);
  return { windowId, entry };
}

/** Opens "Find duplicate tabs …" from the context menu of a window's row. */
async function findIn(tree, entry) {
  const row = `.row[data-id="${entry}"] .main`;
  await tree.waitForSelector(row);
  await tree.click(row, { button: 'right' });
  await tree.waitForSelector('.context-menu');
  await tree.evaluate(() =>
    [...document.querySelectorAll('.context-menu [role="menuitem"]')]
      .find((item) =>
        ['Find duplicate tabs …', 'Doppelte Tabs finden …'].includes(
          item.querySelector('.label')?.textContent.trim(),
        ),
      )
      .click(),
  );
}

export async function duplicatesOfOneWindow(t, s, pages) {
  // The page the test reads the tree from opens first, not over the tree's later (behind
  // another tab its frames wait, and a click with them).
  await s.nodes();
  const tree = await s.extensionPage('tree.html');
  await tree.waitForSelector('.tree');
  const [a, b, asks] = ['twice', 'once', 'asks'].map((name) => pages.url(`dup-${name}`));

  await t.test('only this window: one tab closes, one undo opens it again', async () => {
    const one = await windowWith(s, [a, b, a]);
    const other = await windowWith(s, [a, b]);
    await findIn(tree, one.entry);
    await tree.waitForSelector(DIALOG);
    const shown = await tree.$eval(DIALOG, (dialog) => ({
      window: dialog.querySelector('.where select').value,
      copies: dialog.querySelectorAll('input[type="radio"]').length,
      places: [...dialog.querySelectorAll('ul .title')].map((title) => title.textContent.trim()),
    }));
    assert.equal(shown.window, one.entry);
    // Two copies and "Keep none", for one address.
    assert.equal(shown.copies, 3);
    // Chrome may put the third below the second: then the row says that too.
    assert.deepEqual(
      shown.places.map((place) => place.split(' · ')[0]),
      ['Tab 1', 'Tab 3'],
      'which tab of the window each one is',
    );
    await tree.click(`${DIALOG} .btn-danger`);
    await waitFor(async () => (await openIn(s, one.windowId)).length === 2, TIME);
    assert.deepEqual((await openIn(s, one.windowId)).sort(), [a, b].sort());
    assert.deepEqual(await openIn(s, other.windowId), [a, b], 'the other window is left alone');

    await s.send({ type: 'undo' });
    await waitFor(async () => (await openIn(s, one.windowId)).length === 3, TIME);
    assert.deepEqual((await openIn(s, one.windowId)).sort(), [a, a, b].sort());
  });

  await t.test('nothing twice: a notice, no dialog', async () => {
    const { entry } = await windowWith(s, [b]);
    await findIn(tree, entry);
    await tree.waitForFunction(
      () => /No duplicate tabs in|Keine doppelten Tabs in/.test(document.body.innerText),
      TIME,
    );
    assert.equal(await tree.$(DIALOG), null);
  });

  await t.test('a page asks before it is left, "Stay": the tab is in the tree again', async () => {
    const { windowId, entry } = await windowWith(s, [asks, asks]);
    const found = [];
    for (const page of await s.browser.pages()) if (page.url() === asks) found.push(page);
    assert.equal(found.length, 2);
    const dialogs = [];
    for (const page of found) {
      await page.evaluate(() =>
        addEventListener('beforeunload', (event) => {
          event.preventDefault();
          event.returnValue = 'stay?';
        }),
      );
      page.once('dialog', (dialog) => dialogs.push(dialog));
      await page.bringToFront();
      await page.click('h1');
    }
    await findIn(tree, entry);
    await tree.waitForSelector(DIALOG);
    await tree.click(`${DIALOG} .btn-danger`);
    await waitFor(async () => dialogs.length === 1, TIME);
    await dialogs[0].dismiss();
    assert.equal((await openIn(s, windowId)).length, 2, 'both are open');
    // The browser tells of the tab again with what happens in it, or in its window.
    await s.run((id, url) => chrome.tabs.create({ windowId: id, url }), windowId, b);
    await waitFor(async () => {
      const nodes = await s.nodes();
      const open = descendants(nodes, entry).filter((n) => n.type === 'tab' && n.chromeTabId);
      return open.filter((n) => n.url === asks).length === 2;
    }, TIME);
  });
  await tree.close();
}
