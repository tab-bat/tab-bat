/* global chrome -- code run in the extension pages */
// Windows taken back from the archive and dragged into and out of it in the test Firefox, as
// `archive-back.test.mjs` for Chrome: an open window dropped on the collapsed archive closes
// there and undo opens it again; the icon and the context menu take windows back closed;
// dragged out, one is where it was dropped; "Keep in the list" on an open unnamed window, its
// mark, and off again. Skipped without a test Firefox on a developer's
// machine; on CI that fails.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { descendants, pageServer, removeTempDirs, syntheticDrag, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

let pages;
let s;

after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

test(
  'Firefox: windows dragged into the archive and taken back',
  { timeout: 180000, skip: firefoxSkip() },
  async () => {
    requireFirefox();
    pages = await pageServer();
    s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
    await s.setStorage({ language: 'en' });
    const tree = await s.extensionPage('tree.html');
    await tree.waitForSelector('.tree');
    const until = async (check) => assert.ok(await waitFor(check), String(check));
    const node = async (id) => (await s.nodes()).find((n) => n.id === id);
    const archived = async (id) => Boolean((await node(id)).archivedAt);
    const tabsIn = (nodes, id) => descendants(nodes, id).filter((n) => n.type === 'tab');

    const openWindow = async (name) => {
      const urls = ['a', 'b'].map((n) => pages.url(`${name}-${n}`));
      const windowId = await s.run((url) => chrome.windows.create({ url }).then((w) => w.id), urls);
      return waitFor(async () => {
        const nodes = await s.nodes();
        const found = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
        const tabs = found ? tabsIn(nodes, found.id) : [];
        return tabs.length === 2 && tabs.every((n, i) => n.url === urls[i]) ? found.id : undefined;
      });
    };
    const isOpen = async (id) => {
      const tabs = tabsIn(await s.nodes(), id);
      return tabs.length === 2 && tabs.every((n) => n.chromeTabId !== null);
    };
    const trip = await openWindow('trip');
    const work = await openWindow('work');
    await tree.waitForSelector(`.row[data-id="${work}"] .main`);
    await syntheticDrag(tree);

    // Into the collapsed, empty archive: its heading is marked and takes it.
    const dropOnHead = (id) =>
      tree.evaluate((from) => {
        window.__drag.start(from);
        window.__drag.dropElement('[data-archive-head]');
      }, id);
    await dropOnHead(trip);
    await until(() => archived(trip));
    assert.equal((await node(trip)).chromeWindowId, null);
    await s.send({ type: 'undo' });
    await until(async () => !(await archived(trip)) && (await isOpen(trip)));
    for (const id of [trip, work]) {
      await dropOnHead(id);
      await until(() => archived(id));
    }

    // The icon in the row, then the menu: back in the list, closed.
    await tree.click('[data-archive-head] button');
    await tree.waitForSelector(`.archive .row[data-id="${trip}"]`);
    await tree.evaluate(
      (id) =>
        document
          .querySelector(`.row[data-id="${id}"] [aria-label="Move back to the list"]`)
          .click(),
      trip,
    );
    await until(async () => !(await archived(trip)));
    assert.equal((await node(trip)).chromeWindowId, null);
    await s.send({ type: 'undo' });
    await until(() => archived(trip));
    await tree.waitForSelector(`.archive .row[data-id="${trip}"] .main`);
    await tree.click(`.row[data-id="${trip}"] .main`, { button: 'right' });
    await tree.waitForSelector('.context-menu');
    await tree.evaluate(() =>
      [...document.querySelectorAll('.context-menu [role="menuitem"]')]
        .find(
          (item) => item.querySelector('.label')?.textContent.trim() === 'Move back to the list',
        )
        .click(),
    );
    await until(async () => !(await archived(trip)));

    // Opened and closed, it stays in the list.
    await s.send({ type: 'restore', nodeId: trip });
    await until(() => isOpen(trip));
    await s.run((id) => chrome.windows.remove(id), (await node(trip)).chromeWindowId);
    await until(async () => (await node(trip)).chromeWindowId === null);
    assert.equal(await archived(trip), false);

    // Dragged out: before the window it is dropped on.
    await tree.waitForSelector(`.archive .row[data-id="${work}"]`);
    await tree.evaluate(
      (from, to) => {
        window.__drag.start(from);
        window.__drag.drop(to, 0.05);
      },
      work,
      trip,
    );
    await until(async () => !(await archived(work)));
    const top = (await s.nodes()).find((n) => n.type === 'root').children;
    assert.equal(top.indexOf(work), top.indexOf(trip) - 1);

    // Taken back, both are kept in the list and show it. An open window gets it from its menu,
    // stays when it closes, and loses it again; undo brings it back.
    const mark = (id) => `.row[data-id="${id}"] [role="img"][aria-label^="Kept in the list"]`;
    for (const id of [trip, work]) await tree.waitForSelector(mark(id));
    const fresh = await openWindow('fresh');
    await tree.waitForSelector(`.row[data-id="${fresh}"] .main`);
    const pick = async (id, label) => {
      await tree.click(`.row[data-id="${id}"] .main`, { button: 'right' });
      await tree.waitForSelector('.context-menu');
      await tree.evaluate(
        (wanted) =>
          [...document.querySelectorAll('.context-menu [role="menuitem"]')]
            .find((item) => item.querySelector('.label')?.textContent.trim() === wanted)
            .click(),
        label,
      );
    };
    const kept = async () => Boolean((await node(fresh)).keepInList);
    await pick(fresh, 'Keep in the list');
    await until(kept);
    await tree.waitForSelector(mark(fresh));
    await s.run((id) => chrome.windows.remove(id), (await node(fresh)).chromeWindowId);
    await until(async () => (await node(fresh)).chromeWindowId === null);
    assert.equal(await archived(fresh), false, 'closed, it stays in the list');
    await pick(fresh, 'Don’t keep in the list');
    await until(async () => !(await kept()));
    await tree.waitForSelector(mark(fresh), { hidden: true });
    await s.send({ type: 'undo' });
    await until(kept);
    await tree.close();
    assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
  },
);
