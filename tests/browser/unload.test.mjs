/* global chrome -- code run in the extension pages */
// Unloaded tabs in Chrome: the tree marks a tab the browser unloaded and forgets the mark when
// it loads again; "Unload tabs" unloads a window's tabs but its active one; a saved window
// opened without loading (asked, or by the setting) has only its active tab loaded, and the
// unloaded ones keep the titles of their entries in the tree, also in Chrome when a tab is
// unloaded before its page brought its title. The tabs of a larger window wait together for
// their addresses: their pages are asked for at the same time, not one after the other. Tabs
// marked "Open with the window" load with only the active tab loading, unless asked not to.
// covers: src/lib/tree/discard.ts, src/lib/background/browser-actions/opening.ts
// covers: src/entrypoints/options/parts/OpenLoad.svelte
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  descendants,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  settled,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
/** Pages that answer only after this long, as a slow server does. */
const SLOW_MS = 1500;
/** Pages under `/late-` answer at once, but bring their title only after this long. */
const LATE_MS = 8000;
let slow;
let slowBase;
/** Requests for `/big-…` the slow server is answering right now, and the most at once. */
const big = { now: 0, most: 0 };

before(async () => {
  pages = await pageServer();
  slow = createServer((request, response) => {
    // The path as the title, as text: what the test asks for, never markup.
    const title = request.url
      .slice(1)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    if (request.url.startsWith('/late-')) {
      // The address is known at once (the page starts to come in), the title comes late.
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.write('<!doctype html><body>');
      const timer = setTimeout(() => response.end(`<title>${title}</title>`), LATE_MS);
      response.on('close', () => clearTimeout(timer));
      return;
    }
    // The first tab of the big window is the active one and loads anyway: not counted.
    const counted = request.url.startsWith('/big-') && request.url !== '/big-0';
    if (counted) big.most = Math.max(big.most, ++big.now);
    setTimeout(() => {
      if (counted) big.now--;
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(`<!doctype html><title>${title}</title>`);
    }, SLOW_MS);
  });
  await new Promise((resolve) => slow.listen(0, '127.0.0.1', resolve));
  slowBase = `http://127.0.0.1:${slow.address().port}`;
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  slow?.closeAllConnections();
  await new Promise((resolve) => (slow ? slow.close(resolve) : resolve()));
  removeTempDirs();
});

/**
 * The browser's tabs of a window: `~` for unloaded, `*` active. Only marks: Chrome may report
 * no address for a tab it unloaded right after opening it.
 */
async function strip(windowId) {
  return s.run(
    async (id) =>
      (await chrome.tabs.query({ windowId: id }).catch(() => [])).map(
        (tab) => `${tab.discarded ? '~' : ''}${tab.active ? '*' : ''}`,
      ),
    windowId,
  );
}

/** The window's tabs in the tree (as the background has them): `~` for unloaded, and titles. */
async function tree(windowNodeId) {
  const nodes = await s.viewNodes();
  return descendants(nodes, windowNodeId)
    .filter((n) => n.type === 'tab')
    .map((n) => ({
      name: `${n.url.replace(`${pages.base}/`, '')}${n.discarded ? '~' : ''}`,
      title: n.title,
    }));
}

/** A named window with the tabs a, b, c, b in front. */
async function makeWindow(name) {
  const urls = ['a', 'b', 'c'].map((n) => pages.url(`${name}-${n}`));
  const windowId = await s.run(async (urls) => {
    const w = await chrome.windows.create({ url: urls, focused: false });
    const tabs = await chrome.tabs.query({ windowId: w.id });
    await chrome.tabs.update(tabs[1].id, { active: true });
    return w.id;
  }, urls);
  // The pages loaded, with their titles.
  await waitFor(async () =>
    (await s.run((id) => chrome.tabs.query({ windowId: id }), windowId)).every(
      (tab) => tab.status === 'complete' && tab.title === new URL(tab.url).pathname.slice(1),
    ),
  );
  assert.deepEqual(await settled(s, 15000), []);
  const win = (await s.nodes()).find((n) => n.type === 'window' && n.chromeWindowId === windowId);
  await s.send({ type: 'rename', nodeId: win.id, name });
  await waitFor(async () => (await s.viewNodes()).some((n) => n.name === name));
  return { id: win.id, windowId };
}

/** Closes the window in the browser; it stays saved under its name. */
async function closeKept(w) {
  await s.send({ type: 'save-close', nodeId: w.id });
  await waitFor(
    async () => (await s.viewNodes()).find((n) => n.id === w.id)?.chromeWindowId === null,
  );
  assert.deepEqual(await settled(s), []);
}

/** The browser window the saved window opened in, once its tabs are all there. */
async function opened(w, count) {
  const windowId = await waitFor(
    async () => (await s.viewNodes()).find((n) => n.id === w.id)?.chromeWindowId ?? undefined,
  );
  await waitFor(async () => (await strip(windowId)).length === count);
  assert.deepEqual(await settled(s), []);
  return windowId;
}

// Six cases, each waiting for the background to settle (a second each) a few times.
test('unloaded tabs in Chrome', { timeout: 360000 }, async (t) => {
  await t.test(
    '"Unload tabs" of a window: all but the active one, marked in the tree',
    async () => {
      const w = await makeWindow('unload');
      await s.send({ type: 'unload', nodeIds: [w.id] });
      assert.ok(
        await waitFor(async () => (await strip(w.windowId)).join() === '~,*,~'),
        `a and c unloaded: ${(await strip(w.windowId)).join()}`,
      );
      assert.ok(
        await waitFor(
          async () =>
            (await tree(w.id)).map((tab) => tab.name).join() === 'unload-a~,unload-b,unload-c~',
          { soft: true },
        ),
        `marked: ${JSON.stringify(await tree(w.id))} ${JSON.stringify((await s.viewNodes()).filter((n) => n.type === 'tab'))}`,
      );
      // The titles stay those of the pages.
      assert.deepEqual(
        (await tree(w.id)).map((tab) => tab.title),
        ['unload-a', 'unload-b', 'unload-c'],
      );

      // Going to an unloaded tab loads it, and the mark goes.
      const a = (await s.viewNodes()).find((n) => n.url === pages.url('unload-a'));
      await s.send({ type: 'activate', nodeId: a.id });
      assert.ok(
        await waitFor(async () => !(await s.viewNodes()).find((n) => n.id === a.id).discarded),
        'a loaded again',
      );
      assert.deepEqual(await settled(s), []);
    },
  );

  await t.test('a saved window opened without loading: only its active tab loads', async () => {
    // Saved, with titles of their own (not those of the pages), b in front.
    await s.send({
      type: 'import',
      data: backupOf([
        {
          id: 'asleep',
          name: 'Asleep',
          tabs: ['a', 'b', 'c'].map((n) => ({
            id: `asleep-${n}`,
            url: pages.url(`asleep-${n}`),
            title: `Saved ${n}`,
            active: n === 'b',
          })),
        },
      ]),
    });
    const w = await waitFor(async () =>
      (await s.viewNodes()).find((n) => n.type === 'window' && n.name === 'Asleep'),
    );
    await s.send({ type: 'restore', nodeId: w.id, unloaded: true });
    const windowId = await opened(w, 3);
    assert.ok(
      await waitFor(async () => (await strip(windowId)).join() === '~,*,~', { soft: true }),
      `a and c unloaded: ${(await strip(windowId)).join()}`,
    );
    assert.ok(
      await waitFor(
        async () =>
          (await tree(w.id)).map((tab) => tab.name).join() === 'asleep-a~,asleep-b,asleep-c~',
      ),
      `marked: ${JSON.stringify(await tree(w.id))} ${JSON.stringify((await s.viewNodes()).filter((n) => n.type === 'tab'))}`,
    );
    // Chrome opens each tab and unloads it once it knows its address; these pages answer at
    // once, so they bring their titles first, which the entries then take (FEATURES.md: "unless
    // in Chrome a page brought its own before it was unloaded"). A title of neither kind would
    // be a mix-up of entries. A tab unloaded before its page brought a title keeps the entry's
    // own: the next step. Firefox, which opens them unloaded at once, keeps the entries' own
    // titles (`firefox-unload.test.mjs`).
    const entries = await tree(w.id);
    assert.equal(entries.length, 3, 'the three entries are there to look at');
    entries.forEach((tab, i) => {
      const name = ['a', 'b', 'c'][i];
      assert.ok([`Saved ${name}`, `asleep-${name}`].includes(tab.title), `title: ${tab.title}`);
    });
  });

  await t.test(
    'unloaded before its page brought a title: the entry keeps its own (Chrome)',
    async () => {
      // Pages that start at once but bring their titles late: Chrome knows each tab's address
      // and unloads it before the title is there. Its stand-in, the address, never replaces
      // the entry's own title.
      await s.send({
        type: 'import',
        data: backupOf([
          {
            id: 'late',
            name: 'Late',
            tabs: ['a', 'b', 'c'].map((n) => ({
              id: `late-${n}`,
              url: `${slowBase}/late-${n}`,
              title: `Kept ${n}`,
              active: n === 'b',
            })),
          },
        ]),
      });
      const w = await waitFor(async () =>
        (await s.viewNodes()).find((n) => n.type === 'window' && n.name === 'Late'),
      );
      await s.send({ type: 'restore', nodeId: w.id, unloaded: true });
      const windowId = await waitFor(
        async () => (await s.viewNodes()).find((n) => n.id === w.id)?.chromeWindowId ?? undefined,
      );
      const unloadedNow = await waitFor(async () => {
        const now = await strip(windowId);
        return now.join() === '~,*,~' ? now : undefined;
      });
      assert.ok(unloadedNow, 'a and c unloaded');
      const entries = async () =>
        descendants(await s.viewNodes(), w.id).filter((n) => n.type === 'tab');
      // Unloaded in the tree too, with the addresses as the browser has them.
      assert.ok(
        await waitFor(async () => {
          const now = await entries();
          return now.length === 3 && now[0].discarded && now[2].discarded;
        }),
        `marked: ${JSON.stringify(await entries())}`,
      );
      const titles = async () => (await entries()).map((n) => n.title);
      assert.deepEqual(await titles(), ['Kept a', 'Kept b', 'Kept c'], 'their own titles');
      // The page of the tab in front brings its title in the end, and only that entry takes it.
      assert.ok(
        await waitFor(async () => (await titles())[1] === 'late-b', { timeout: LATE_MS + 10000 }),
        `the loaded tab takes its page's title: ${JSON.stringify(await titles())}`,
      );
      assert.deepEqual(await titles(), ['Kept a', 'late-b', 'Kept c'], 'the unloaded keep theirs');
      assert.deepEqual(await settled(s), []);
    },
  );

  await t.test(
    'opened without loading, then an undo of something else: no duplicates; going to one loads its page',
    async () => {
      const w = await makeWindow('undo');
      await closeKept(w);
      await s.send({ type: 'restore', nodeId: w.id, unloaded: true });
      const windowId = await opened(w, 3);
      await waitFor(async () => (await strip(windowId)).join() === '~,*,~');
      await waitFor(
        async () => (await tree(w.id)).map((tab) => tab.name).join() === 'undo-a~,undo-b,undo-c~',
      );
      // Undo of a rename reconciles the tree with the browser: the unloaded tabs, which Chrome
      // may report without an address, stay the entries they were.
      await s.send({ type: 'rename', nodeId: w.id, name: 'undo renamed' });
      await waitFor(async () => (await s.viewNodes()).some((n) => n.name === 'undo renamed'));
      await s.send({ type: 'undo' });
      await waitFor(async () => (await s.viewNodes()).some((n) => n.name === 'undo'));
      assert.deepEqual(await settled(s), []);
      const mine = (nodes) =>
        nodes.filter((n) => n.type === 'tab' && (n.url === '' || n.url.includes('/undo-')));
      assert.equal(
        mine(await s.viewNodes()).length,
        3,
        `no duplicates: ${JSON.stringify(mine(await s.viewNodes()))}`,
      );
      assert.deepEqual(
        (await tree(w.id)).map((tab) => tab.name),
        ['undo-a~', 'undo-b', 'undo-c~'],
      );

      // A tab never loaded comes to the front: its page loads, and its entry keeps the address.
      const a = (await s.viewNodes()).find((n) => n.url === pages.url('undo-a'));
      await s.send({ type: 'activate', nodeId: a.id });
      assert.ok(
        await waitFor(
          async () => {
            const tab = await s.run((id) => chrome.tabs.get(id), a.chromeTabId);
            return tab.status === 'complete' && tab.url === pages.url('undo-a') && !tab.discarded;
          },
          { soft: true },
        ),
        `the page loaded: ${JSON.stringify(await s.run((id) => chrome.tabs.get(id), a.chromeTabId))}`,
      );
      assert.ok(
        await waitFor(
          async () => {
            const node = (await s.viewNodes()).find((n) => n.id === a.id);
            return !node.discarded && node.url === pages.url('undo-a') && node.title === 'undo-a';
          },
          { soft: true },
        ),
        `the entry: ${JSON.stringify((await s.viewNodes()).find((n) => n.id === a.id))}`,
      );
      assert.deepEqual(await settled(s), []);
    },
  );

  await t.test(
    'a larger window of slow pages: its tabs wait together for their addresses',
    async () => {
      const count = 12;
      await s.send({
        type: 'import',
        data: backupOf([
          {
            id: 'big',
            name: 'Big',
            tabs: Array.from({ length: count }, (_, i) => ({
              id: `big${i}`,
              url: `${slowBase}/big-${i}`,
              title: `Big ${i}`,
            })),
          },
        ]),
      });
      const w = await waitFor(async () =>
        (await s.viewNodes()).find((n) => n.type === 'window' && n.name === 'Big'),
      );
      await s.send({ type: 'restore', nodeId: w.id, unloaded: true });
      const windowId = await waitFor(
        async () => (await s.viewNodes()).find((n) => n.id === w.id)?.chromeWindowId ?? undefined,
      );
      const unloaded = `*${',~'.repeat(count - 1)}`;
      assert.ok(
        await waitFor(async () => (await strip(windowId)).join() === unloaded, {
          soft: true,
          timeout: 30000,
        }),
        `all but the first unloaded: ${(await strip(windowId)).join()}`,
      );
      // Together, not one after the other: the server answered several of the tabs to be
      // unloaded at the same time (one after the other it would never be more than one).
      // Counted at the server, not timed: a slow machine changes nothing here.
      assert.ok(big.most > 1, `the most pages asked for at once: ${big.most}`);
      assert.deepEqual(await settled(s), []);
      // The entries keep their addresses, and their titles unless the page brought its own
      // before it was unloaded (these pages answer whole, title and all, when Chrome learns
      // the address; the step with late titles holds the entries' own).
      const entries = descendants(await s.viewNodes(), w.id).filter((n) => n.type === 'tab');
      assert.equal(entries.length, count);
      entries.forEach((n, i) => {
        assert.equal(n.url, `${slowBase}/big-${i}`);
        assert.ok([`Big ${i}`, `big-${i}`].includes(n.title), `title of ${i}: ${n.title}`);
      });
    },
  );

  await t.test(
    'opened without loading: one entry per tab, nesting kept, also when Chrome gives new ids',
    async () => {
      const count = 10;
      const data = backupOf([
        {
          id: 'ids',
          name: 'Ids',
          tabs: Array.from({ length: count }, (_, i) => ({
            id: `ids${i}`,
            url: pages.url(`ids-${i}`),
            title: `Ids ${i}`,
          })),
        },
      ]);
      // Every second tab nested under the one before it.
      const byId = new Map(data.nodes.map((n) => [n.id, n]));
      for (let i = 1; i < count; i += 2) {
        const child = byId.get(`ids${i}`);
        byId.get('ids').children = byId.get('ids').children.filter((id) => id !== child.id);
        byId.get(`ids${i - 1}`).children.push(child.id);
        child.parentId = `ids${i - 1}`;
      }
      await s.send({ type: 'import', data });
      const w = await waitFor(async () =>
        (await s.viewNodes()).find((n) => n.type === 'window' && n.name === 'Ids'),
      );
      const shapeOf = async () =>
        descendants(await s.viewNodes(), w.id)
          .filter((n) => n.type === 'tab')
          .map((n) => `${n.id}<${n.parentId}`);
      const before = await shapeOf();
      // What the browser says: the tabs it creates and the ones it replaces.
      await s.run(() => {
        globalThis.seen = { created: [], replaced: [] };
        chrome.tabs.onCreated.addListener((tab) => globalThis.seen.created.push(tab.id));
        chrome.tabs.onReplaced.addListener((added, removed) =>
          globalThis.seen.replaced.push([added, removed]),
        );
      });
      await s.send({ type: 'restore', nodeId: w.id, unloaded: true });
      const windowId = await waitFor(
        async () => (await s.viewNodes()).find((n) => n.id === w.id)?.chromeWindowId ?? undefined,
      );
      assert.ok(
        await waitFor(async () => (await strip(windowId)).join() === `*${',~'.repeat(count - 1)}`, {
          soft: true,
          timeout: 30000,
        }),
        `all but the first unloaded: ${(await strip(windowId)).join()}`,
      );
      assert.deepEqual(await settled(s), []);
      const seen = await s.run(() => globalThis.seen);
      const open = await s.run(
        async (id) => (await chrome.tabs.query({ windowId: id })).map((tab) => tab.id),
        windowId,
      );
      const changed = open.filter((id) => !seen.created.includes(id));
      // Chrome 157 headless: whether unloading replaced tabs, said in the test's output.
      t.diagnostic(`replaced on unloading: ${seen.replaced.length}, new ids: ${changed.length}`);
      const entries = descendants(await s.viewNodes(), w.id).filter((n) => n.type === 'tab');
      assert.equal(entries.length, count, `entries: ${JSON.stringify(entries)}`);
      assert.deepEqual(entries.map((n) => n.chromeTabId).sort(), [...open].sort());
      assert.deepEqual(await shapeOf(), before);
    },
  );

  await t.test('the setting makes it the default; asked to load, all load', async () => {
    const w = await makeWindow('setting');
    await closeKept(w);
    await s.setStorage({ openLoad: 'unloaded' });
    await s.send({ type: 'restore', nodeId: w.id });
    let windowId = await opened(w, 3);
    assert.ok(
      await waitFor(async () => (await strip(windowId)).join() === '~,*,~'),
      `a and c unloaded: ${(await strip(windowId)).join()}`,
    );

    await closeKept(w);
    await s.send({ type: 'restore', nodeId: w.id, unloaded: false });
    windowId = await opened(w, 3);
    assert.deepEqual(await strip(windowId), ['', '*', '']);
    await s.setStorage({ openLoad: 'load' });
  });

  await t.test(
    'tabs marked "Open with the window" load too; not with the option off, nor when asked not to',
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
      const w = await waitFor(async () =>
        (await s.viewNodes()).find((n) => n.type === 'window' && n.name === 'Marked'),
      );
      const opensAs = async (message, want, what) => {
        await s.send({ type: 'restore', nodeId: w.id, ...message });
        const windowId = await opened(w, 3);
        const there = await waitFor(async () => (await strip(windowId)).join() === want, {
          soft: true,
        });
        assert.ok(there, `${what}: ${(await strip(windowId)).join()}`);
        await closeKept(w);
      };
      await s.setStorage({ openLoad: 'unloaded' });
      await opensAs({}, '*,,~', 'the marked one loads');
      await opensAs({ unloaded: true }, '*,~,~', 'asked to open without loading');
      await s.setStorage({ openLoadMarked: false });
      await opensAs({}, '*,~,~', 'the option off');
      await s.setStorage({ openLoad: 'load', openLoadMarked: true });
    },
  );
});
