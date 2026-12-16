/* global chrome -- code run in the extension pages */
// Unloaded tabs in Firefox, which opens a tab unloaded at once (`discarded: true`, with a
// title) where Chrome opens it and unloads it: a saved window opened without loading has only
// its first tab loaded, the others unloaded with the titles of their entries, in Firefox's tab
// strip and in the tree; "Unload tab" unloads a loaded one and the tree marks it. A tab marked
// "Open with the window" loads where only the active tab is to load, unless asked not to. Skipped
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
          (await chrome.tabs.query({ windowId: id })).map(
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

    /** The entry of a tab of the window, by its page's name. */
    const entry = async (name) =>
      (await s.viewNodes()).find((n) => n.id !== windowNode.id && n.url === pages.url(name));
    /** Brings tabs to the front one after the other (each loads); the last stays in front. */
    const activate = async (...names) => {
      for (const name of names) {
        await s.send({ type: 'activate', nodeId: (await entry(name)).id });
        assert.ok(
          await waitFor(async () => {
            const tab = await entry(name);
            return tab && !tab.discarded && tab.active;
          }),
          `${name} in front: ${(await tree()).join()}`,
        );
      }
    };
    /** Which tabs are unloaded, in the tree and in Firefox: `~` marks them. */
    const marks = async () => ({
      tree: (await tree()).map((t) => t.split(' ')[0]).join(),
      strip: (await strip()).map((t) => t.split(' ')[0]).join(),
    });

    await t.test('"Unload tabs" of the whole window: all but the active one', async () => {
      await activate('ff-c', 'ff-a');
      await s.send({ type: 'unload', nodeIds: [windowNode.id] });
      const want = { tree: 'ff-a,ff-b~,ff-c~', strip: 'ff-a,ff-b~,ff-c~' };
      assert.ok(
        await waitFor(async () => JSON.stringify(await marks()) === JSON.stringify(want)),
        `b and c unloaded: ${JSON.stringify(await marks())}`,
      );
      assert.deepEqual(await settled(s), []);
    });

    await t.test('"Unload other tabs": all of the window but this one', async () => {
      await activate('ff-b', 'ff-c');
      await s.send({ type: 'unload', nodeIds: [(await entry('ff-c')).id], others: true });
      const want = { tree: 'ff-a~,ff-b~,ff-c', strip: 'ff-a~,ff-b~,ff-c' };
      assert.ok(
        await waitFor(async () => JSON.stringify(await marks()) === JSON.stringify(want)),
        `a and b unloaded: ${JSON.stringify(await marks())}`,
      );
      assert.deepEqual(await settled(s), []);
    });

    await t.test(
      'tabs marked "Open with the window" load with only the active tab loading',
      async () => {
        await s.send({
          type: 'import',
          data: backupOf([
            {
              id: 'mk',
              name: 'Marked',
              nextOnClose: 'order',
              tabs: ['a', 'm', 'b'].map((n) => ({
                id: `mk-${n}`,
                url: pages.url(`mk-${n}`),
                startTab: n === 'm',
              })),
            },
          ]),
        });
        const marked = () =>
          s.viewNodes().then((all) => all.find((n) => n.type === 'window' && n.name === 'Marked'));
        const { id } = await waitFor(marked);
        const unloadedOf = async () => {
          const windowId = (await marked()).chromeWindowId;
          if (windowId === null) return '';
          return s.run(
            async (of) =>
              (await chrome.tabs.query({ windowId: of }))
                .map((tab) => (tab.discarded ? '~' : '+'))
                .join(''),
            windowId,
          );
        };
        const opensAs = async (message, want, what) => {
          await s.send({ type: 'restore', nodeId: id, ...message });
          const there = await waitFor(async () => (await unloadedOf()) === want, { soft: true });
          assert.ok(there, `${what}: ${await unloadedOf()}`);
          assert.deepEqual(await settled(s), []);
          await s.send({ type: 'save-close', nodeId: id });
          await waitFor(async () => (await marked()).chromeWindowId === null);
        };
        const store = (items) => s.run((all) => chrome.storage.local.set(all), items);
        await store({ openLoad: 'unloaded' });
        await opensAs({}, '++~', 'the marked one loads');
        await opensAs({ unloaded: true }, '+~~', 'asked to open without loading');
        await store({ openLoadMarked: false });
        await opensAs({}, '+~~', 'the option off');
        await store({ openLoad: 'load', openLoadMarked: true });
      },
    );

    assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
  },
);
