/* global chrome -- code run in the extension pages */
// "Move to the archive" in the test Firefox, from the context menu of an open, named window: it
// closes in the browser and is in the archive with its name and all its tabs; undo opens it
// again. As `move-to-archive.test.mjs` for Chrome. Skipped without a test Firefox on a
// developer's machine; on CI that fails.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { descendants, pageServer, removeTempDirs, waitFor } from './lib.mjs';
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

const tabsIn = (nodes, id) => descendants(nodes, id).filter((n) => n.type === 'tab');

test(
  'Firefox: an open window moved to the archive, and back with undo',
  { timeout: 180000, skip: firefoxSkip() },
  async () => {
    requireFirefox();
    pages = await pageServer();
    s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
    await s.setStorage({ language: 'en' });
    const tree = await s.extensionPage('tree.html');
    await tree.waitForSelector('.tree');

    const urls = ['a', 'b'].map((n) => pages.url(`trip-${n}`));
    const windowId = await s.run((url) => chrome.windows.create({ url }).then((w) => w.id), urls);
    const nodeId = await waitFor(async () => {
      const nodes = await s.nodes();
      const node = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
      const tabs = node ? tabsIn(nodes, node.id) : [];
      return tabs.length === 2 && tabs.every((n, i) => n.url === urls[i]) ? node.id : undefined;
    });
    const node = async () => (await s.nodes()).find((n) => n.id === nodeId);
    await s.send({ type: 'rename', nodeId, name: 'Trip' });
    await waitFor(async () => (await node()).name === 'Trip');

    await tree.waitForSelector(`.row[data-id="${nodeId}"] .main`);
    await tree.click(`.row[data-id="${nodeId}"] .main`, { button: 'right' });
    await tree.waitForSelector('.context-menu');
    await tree.evaluate(() =>
      [...document.querySelectorAll('.context-menu [role="menuitem"]')]
        .find((item) => item.querySelector('.label')?.textContent.trim() === 'Move to the archive')
        .click(),
    );
    await waitFor(async () => Boolean((await node()).archivedAt));
    await waitFor(() =>
      s.run((id) => chrome.windows.getAll().then((all) => all.every((w) => w.id !== id)), windowId),
    );
    const nodes = await s.nodes();
    assert.equal((await node()).name, 'Trip');
    assert.deepEqual(
      tabsIn(nodes, nodeId).map((n) => [n.url, n.chromeTabId]),
      urls.map((url) => [url, null]),
      'every tab is saved in the archive',
    );

    await s.send({ type: 'undo' });
    await waitFor(async () => {
      const back = await node();
      const tabs = tabsIn(await s.nodes(), nodeId);
      return (
        back.archivedAt === undefined &&
        back.chromeWindowId !== null &&
        tabs.length === 2 &&
        tabs.every((n) => n.chromeTabId !== null)
      );
    });
    await tree.close();
    assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
  },
);
