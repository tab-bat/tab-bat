/* global browser -- code run in the extension pages */
// Unloaded tabs in Firefox, which opens a tab unloaded at once (`discarded: true`, with a
// title) where Chrome opens it and unloads it: a saved window opened without loading has only
// its first tab loaded, the others unloaded with the titles of their entries, in Firefox's tab
// strip and in the tree; "Unload tab" unloads a loaded one and the tree marks it. Skipped
// without a test Firefox in `.browsers/` on a developer's machine; on CI that fails.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { backupOf, descendants, pageServer, removeTempDirs, settled, waitFor } from './lib.mjs';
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
  'Firefox: opening without loading, and unloading',
  { timeout: 180000, skip: firefoxSkip() },
  async (t) => {
    requireFirefox();
    pages = await pageServer();
    s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
    await s.send({ type: 'ping' });
    // A saved window whose entries have titles of their own, not those of the pages.
    const names = ['a', 'b', 'c'];
    await s.send({
      type: 'import',
      data: backupOf([
        {
          id: 'w',
          name: 'Asleep',
          tabs: names.map((n) => ({ id: n, url: pages.url(`ff-${n}`), title: `Saved ${n}` })),
        },
      ]),
    });
    const windowNode = await waitFor(async () =>
      (await s.viewNodes()).find((n) => n.type === 'window' && n.name === 'Asleep'),
    );
    /** Its tabs in the tree: name, `~` for unloaded, and title. */
    const tree = async () =>
      descendants(await s.viewNodes(), windowNode.id)
        .filter((n) => n.type === 'tab')
        .map((n) => `${n.url.replace(`${pages.base}/`, '')}${n.discarded ? '~' : ''} ${n.title}`);
    /** Its tabs in Firefox: name, `~` for unloaded, and the title Firefox shows. */
    const strip = async () => {
      const windowId = (await s.viewNodes()).find((n) => n.id === windowNode.id)?.chromeWindowId;
      if (windowId === null || windowId === undefined) return [];
      return s.run(
        async (id, start) =>
          (await browser.tabs.query({ windowId: id })).map(
            (tab) => `${tab.url.replace(start, '')}${tab.discarded ? '~' : ''} ${tab.title}`,
          ),
        windowId,
        `${pages.base}/`,
      );
    };

    await t.test('a saved window opened without loading', async () => {
      await s.send({ type: 'restore', nodeId: windowNode.id, unloaded: true });
      assert.ok(
        await waitFor(async () => (await strip()).length === 3),
        `three tabs: ${(await strip()).join()}`,
      );
      const [first, ...rest] = await strip();
      // The first comes to the front and loads (its page's title then), the others do not.
      assert.match(first, /^ff-a (ff-a|Saved a)$/);
      assert.deepEqual(rest, ['ff-b~ Saved b', 'ff-c~ Saved c']);
      assert.ok(
        await waitFor(async () => (await tree()).slice(1).join() === 'ff-b~ Saved b,ff-c~ Saved c'),
        `marked, with their titles: ${(await tree()).join()}`,
      );
      assert.deepEqual(await settled(s), []);
    });

    await t.test('"Unload tab" on a loaded tab that is not active', async () => {
      // b comes to the front (it loads), so a can be unloaded.
      const b = (await s.viewNodes()).find(
        (n) => n.id !== windowNode.id && n.url === pages.url('ff-b'),
      );
      await s.send({ type: 'activate', nodeId: b.id });
      assert.ok(
        await waitFor(async () => (await tree())[1]?.startsWith('ff-b ')),
        `b loaded: ${(await tree()).join()}`,
      );
      const a = (await s.viewNodes()).find(
        (n) => n.id !== windowNode.id && n.url === pages.url('ff-a'),
      );
      await s.send({ type: 'unload', nodeIds: [a.id] });
      assert.ok(
        await waitFor(async () => (await tree())[0]?.startsWith('ff-a~ ')),
        `a unloaded: ${(await tree()).join()} / ${(await strip()).join()}`,
      );
      assert.deepEqual(await settled(s), []);
    });
  },
);
