/* global chrome -- code run in the extension pages */
// Firefox smoke flow: the test Firefox with the Firefox build as a temporary add-on (see
// firefox.mjs). A window and tab appear in the tree, one opened from the archive goes back
// there when closed, the window shows in "Add link to" on links, the tree
// (a virtual list) draws its rows, a section is sorted once from its heading's menu and
// undone, the state filter shows only the open window, ← and → fold and unfold it, and Esc
// clears it, following the active tab leaves the filter on, a saved window opens with the tab
// in front (no tab created and closed; a refused one the old way) and, closed at once, keeps its
// pages, the reading mark of a window worked tab by tab moves on, stays with "Close and keep"
// and after the restart, with Labs it follows the tab in front and stays there when the window
// closes (`mark-front.mjs`), a tab closed beside a pinned tab
// of a one-by-one window does not come back when the next opens, a tab opened by hand in a
// window reopened with the tabs open at close takes no saved entry, a private window leaves no
// trace, the head shows open/all windows and tabs and follows a window opening, and after a
// restart the tree is still
// there. Skipped without a test Firefox in `.browsers/` on a developer's
// machine; on CI that fails.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  activeTold,
  backupOf,
  chooseByKeys,
  descendants,
  focusRow,
  graceOver,
  headNumbers,
  headSentence,
  headSeen,
  noteActive,
  pageServer,
  readable,
  removeTempDirs,
  sleep,
  slowProxy,
  syntheticDrag,
  tabEventDone,
  waitFor,
} from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';
import { markFollowsFront } from './mark-front.mjs';

let pages;
let s;
/** The tab kept saved with its reading mark by "Close and keep", for the restart. */
let markKept;
const plain = `normal${randomBytes(6).toString('hex')}`;
const secret = `secret${randomBytes(6).toString('hex')}`;
/** Saved windows for the virtual tree: more rows than fit near the view. */
const MANY = 30;
const MANY_TABS = 10;
const manyWindows = Array.from({ length: MANY }, (_, w) => ({
  id: `f${w}`,
  tabs: Array.from({ length: MANY_TABS }, (_, i) => ({
    id: `f${w}t${i}`,
    url: `https://site${i}.example.com/${w}-${i}`,
    title: `Firefox ${w}-${i}`,
  })),
}));

/**
 * The saved windows for the virtual tree, imported by the first step that needs them: each
 * step that uses them makes sure they are there, whichever ran before it.
 */
async function manyImported() {
  const all = async () =>
    (await s.nodes()).filter((n) => n.type === 'tab' && n.title?.startsWith('Firefox ')).length >=
    MANY * MANY_TABS;
  if (!(await all())) await s.send({ type: 'import', data: backupOf(manyWindows) });
  assert.ok(await waitFor(all, { timeout: 60000, every: 500 }), 'the windows are imported');
}

after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** Everything the extension stores in IndexedDB and `storage.local`, as text per place. */
async function everything() {
  const places = { ...(await s.allIndexedDb()) };
  places['storage.local'] = JSON.stringify(await s.storage());
  return Object.fromEntries(Object.entries(places).map(([k, v]) => [k, readable(v)]));
}
const placesWith = (places, text) => Object.keys(places).filter((k) => places[k].includes(text));

/** What the background sent to the tree view port so far, as one text. */
let seen = '';
async function viewSaw(text) {
  return waitFor(async () => {
    seen += JSON.stringify(await s.messages());
    return seen.includes(text);
  });
}

test(
  'Firefox: window and tab in the tree, a private window leaves no trace, a restart keeps the tree',
  { timeout: 240000, skip: firefoxSkip() },
  async (t) => {
    requireFirefox();
    pages = await pageServer();
    const profile = firefoxProfile();
    const extension = firefoxExtensionCopy();
    s = await launchFirefox({ profile, extension });
    assert.equal(
      await s.run(() => chrome.extension.isAllowedIncognitoAccess()),
      true,
      'may run in private windows',
    );
    // A port as the tree view's, from the start: what the view is told.
    await s.send({ type: 'ping' });

    await t.test('a new window and its tab appear in the tree', async () => {
      const windowId = await s.run(
        (url) => chrome.windows.create({ url }).then((w) => w.id),
        pages.url(plain),
      );
      const stored = await waitFor(async () => {
        const nodes = await s.nodes();
        const window = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
        const tab = nodes.find((n) => n.type === 'tab' && n.url === pages.url(plain));
        return window && tab?.parentId === window.id ? tab : undefined;
      });
      assert.ok(stored, 'stored below its window');
      assert.ok(await viewSaw(plain), 'shown in the tree view');
    });

    await t.test('a window opened from the archive goes back there when closed', async () => {
      const url = pages.url(`archive${plain}`);
      const first = await s.run((u) => chrome.windows.create({ url: u }).then((w) => w.id), url);
      const nodeId = await waitFor(async () => {
        const nodes = await s.nodes();
        const window = nodes.find((n) => n.type === 'window' && n.chromeWindowId === first);
        // Its page is there: a window still on about:blank goes when it closes.
        const loaded = window && nodes.some((n) => n.parentId === window.id && n.url === url);
        return loaded ? window.id : undefined;
      });
      const archived = async () => {
        const node = (await s.nodes()).find((n) => n.id === nodeId);
        return node?.archivedAt && node.chromeWindowId === null ? node : undefined;
      };
      await s.run((id) => chrome.windows.remove(id), first);
      const before = await waitFor(archived, { timeout: 10000 });
      const tab = (await s.nodes()).find((n) => n.parentId === nodeId);
      await s.send({ type: 'restore', nodeId: tab.id });
      const opened = await waitFor(async () => {
        const node = (await s.nodes()).find((n) => n.id === nodeId);
        return node?.chromeWindowId && node.fromArchive ? node : undefined;
      });
      await waitFor(async () => (await s.nodes()).find((n) => n.id === tab.id).chromeTabId);
      await s.run((id) => chrome.windows.remove(id), opened.chromeWindowId);
      const back = await waitFor(
        async () => {
          const node = await archived();
          return node && node.archivedAt > before.archivedAt ? node : undefined;
        },
        { timeout: 10000 },
      );
      assert.equal(back.fromArchive, undefined);
      assert.ok(
        (await s.nodes()).some((n) => n.id === tab.id && n.chromeTabId === null),
        'its tab is back as a saved entry',
      );
    });

    await t.test(
      'a window of new tabs only goes when closed; a named one or one with a tab not loaded stays',
      async () => {
        const newTabs = [
          'about:newtab',
          'about:home',
          'about:blank',
          'chrome://browser/content/blanktab.html',
        ];
        const newTabWindow = async () => {
          const windowId = await s.run(() => chrome.windows.create({}).then((w) => w.id));
          const node = await waitFor(async () => {
            const nodes = await s.nodes();
            const window = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
            const tabs = window
              ? descendants(nodes, window.id).filter((n) => n.type === 'tab')
              : [];
            return tabs.length > 0 && tabs.every((tab) => newTabs.includes(tab.url))
              ? window
              : undefined;
          });
          assert.ok(node, 'the window and its new tab are in the tree');
          return { windowId, node };
        };
        const archived = async () =>
          (await s.nodes()).filter((n) => n.archivedAt !== undefined).length;

        const plainNewTab = await newTabWindow();
        const before = await archived();
        await s.run((id) => chrome.windows.remove(id), plainNewTab.windowId);
        assert.ok(await graceOver(s, plainNewTab.node.id), 'closing was decided');
        const nodes = await s.nodes();
        assert.equal(
          nodes.find((n) => n.id === plainNewTab.node.id),
          undefined,
          'gone',
        );
        assert.equal(await archived(), before, 'nothing went to the archive');

        const named = await newTabWindow();
        await s.send({ type: 'rename', nodeId: named.node.id, name: 'Kept new tab' });
        await waitFor(async () => (await s.nodes()).find((n) => n.id === named.node.id)?.name);
        await s.run((id) => chrome.windows.remove(id), named.windowId);
        assert.ok(await graceOver(s, named.node.id), 'closing was decided');
        const kept = (await s.nodes()).find((n) => n.id === named.node.id);
        assert.ok(kept && kept.chromeWindowId === null, 'the named window stays saved');
        assert.equal(kept.archivedAt, undefined, 'in the list, not in the archive');

        // A tab that is not loaded (discarded, or restored lazily) tells its real address: such
        // a window is no window of new tabs only and goes to the archive.
        const lazy = await newTabWindow();
        const page = pages.url(`lazy${plain}`);
        const lazyTab = await s.run(
          (windowId, url) =>
            chrome.tabs
              .create({ windowId, url, discarded: true, title: 'Lazy', active: false })
              .then((tab) => tab.id),
          lazy.windowId,
          page,
        );
        const reported = await s.run((id) => chrome.tabs.get(id), lazyTab);
        assert.equal(reported.discarded, true, 'not loaded');
        assert.equal(reported.url, page, 'the browser tells its real address');
        await waitFor(async () =>
          (await s.nodes()).some((n) => n.parentId === lazy.node.id && n.url === page),
        );
        await s.run((id) => chrome.windows.remove(id), lazy.windowId);
        assert.ok(await graceOver(s, lazy.node.id), 'closing was decided');
        const lazyNode = (await s.nodes()).find((n) => n.id === lazy.node.id);
        assert.ok(lazyNode?.archivedAt, 'in the archive');
      },
    );

    await t.test(
      'tab by tab: the last tab closed, the window opens again with the next',
      async () => {
        await s.send({
          type: 'import',
          target: 'keep',
          data: backupOf([
            {
              id: 'next',
              name: `Next ${plain}`,
              tabs: [
                { id: 'n1', url: pages.url(`next1${plain}`) },
                { id: 'n2', url: pages.url(`next2${plain}`) },
              ],
            },
          ]),
        });
        const byUrl = async (name) =>
          (await s.nodes()).find((n) => n.type === 'tab' && n.url === pages.url(name));
        const first = await waitFor(() => byUrl(`next1${plain}`));
        // The next tab's entry, known before anything opens: the view is told its id.
        const nextId = (await waitFor(() => byUrl(`next2${plain}`))).id;
        const windowId = first.parentId;
        const windowNode = async () => (await s.nodes()).find((n) => n.id === windowId);
        await s.send({ type: 'restore', nodeId: first.id });
        const tabId = await waitFor(async () => (await byUrl(`next1${plain}`))?.chromeTabId);
        const browserWindow = (await windowNode()).chromeWindowId;
        await s.send({ type: 'set-next-on-close', nodeId: windowId, mode: 'order' });
        await waitFor(async () => (await windowNode())?.nextOnClose === 'order');
        // Switched on in the open window: the reading mark on the tab in front.
        assert.equal((await byUrl(`next1${plain}`)).readingMark, true, 'the mark on the open tab');
        await s.messages();
        await s.run((id) => chrome.tabs.remove(id), tabId);
        const told = [];
        const reopened = await waitFor(
          async () => {
            told.push(...(await s.messages()).filter((m) => m.type === 'next-opening'));
            const node = await windowNode();
            const next = await byUrl(`next2${plain}`);
            return node?.chromeWindowId &&
              node.chromeWindowId !== browserWindow &&
              next?.chromeTabId
              ? node
              : undefined;
          },
          { timeout: 15000 },
        );
        assert.ok(reopened, 'open again with the next tab');
        // The view is told that it opens again with its next tab, and then that it no longer does.
        await waitFor(async () => {
          told.push(...(await s.messages()).filter((m) => m.type === 'next-opening'));
          return told.at(-1)?.windows.length === 0;
        });
        assert.deepEqual(
          told.map((m) => m.windows),
          [[{ windowId, tabId: nextId }], []],
        );
        // The same entry, open, with its own address: while the tab still loads it may show
        // another one for a moment (seen with other test files running), so it is waited for.
        const nextAfter = await waitFor(async () => {
          const node = (await s.nodes()).find((n) => n.id === nextId);
          return node?.chromeTabId && node.url === pages.url(`next2${plain}`) ? node : undefined;
        });
        assert.ok(nextAfter, 'the next tab is open with its own address');
        assert.equal(nextAfter.readingMark, true, 'the next tab took the reading mark');
      },
    );

    await t.test(
      'tab by tab: "Open this tab next", the mark moves on and stays with "Close and keep"',
      async () => {
        await s.send({
          type: 'import',
          target: 'keep',
          data: backupOf([
            {
              id: 'mark',
              name: `Mark ${plain}`,
              locked: true,
              nextOnClose: 'order',
              tabs: ['d', 'e', 'f', 'g'].map((id) => ({
                id: `m${id}`,
                url: pages.url(`mark${id}${plain}`),
              })),
            },
          ]),
        });
        const byUrl = async (id) =>
          (await s.nodes()).find(
            (n) => n.type === 'tab' && n.url === pages.url(`mark${id}${plain}`),
          );
        const e = await waitFor(() => byUrl('e'));
        const windowId = e.parentId;
        // d opens next anyway: the mark on e.
        await s.send({ type: 'queue', nodeIds: [e.id], move: 'next' });
        assert.ok(await waitFor(async () => (await byUrl('e'))?.readingMark === true));
        // The queue: d joins it, g dropped on its number comes before it; then it is cleared.
        const places = () =>
          tree.evaluate(() =>
            [...document.querySelectorAll('[data-queue-place]')].map((mark) => [
              mark.closest('.row').dataset.id,
              mark.textContent.trim(),
            ]),
          );
        const [d, g] = [await byUrl('d'), await byUrl('g')];
        await s.setStorage({ language: 'en' });
        const tree = await s.extensionPage('tree.html');
        try {
          await s.send({ type: 'queue', nodeIds: [d.id], move: 'end' });
          const of = async (id) => (await places()).find(([row]) => row === id)?.[1];
          assert.ok(await waitFor(async () => (await of(d.id)) === '2'), 'd waits behind e');
          await tree.evaluate((id) => {
            document.querySelector(`.row[data-id="${id}"]`).scrollIntoView({ block: 'center' });
          }, d.id);
          await syntheticDrag(tree);
          await tree.evaluate(
            async (from, to) => {
              window.__drag.start(from);
              await new Promise((r) => setTimeout(r, 50));
              const mark = document.querySelector(`.row[data-id="${to}"] [data-queue-place]`);
              const rect = mark.getBoundingClientRect();
              window.__drag.dropPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
            },
            g.id,
            d.id,
          );
          assert.ok(await waitFor(async () => (await of(d.id)) === '3'), 'd moved to place 3');
          assert.equal(await of(g.id), '2', 'g is where it was dropped');
          assert.ok((await of(e.id)).includes('Opens next'), 'e stays first');

          // d below g: g dropped on the number of d changes only the queue; beside the number
          // nothing happens.
          await s.send({ type: 'move', nodeId: d.id, targetId: g.id, position: 'inside' });
          assert.ok(await waitFor(async () => (await byUrl('d')).parentId === g.id));
          const f = await byUrl('f');
          await s.send({ type: 'move', nodeId: f.id, targetId: g.id, position: 'inside' });
          assert.ok(await waitFor(async () => (await byUrl('f')).parentId === g.id));
          const below = (await byUrl('g')).children;
          const shows = (id) =>
            tree.evaluate((row) => Boolean(document.querySelector(`.row[data-id="${row}"]`)), id);
          {
            // f, without a place, stays in the list, dimmed with g.
            const start = async () => {
              await tree.evaluate((id) => window.__drag.start(id), g.id);
              await sleep(100);
              return shows(f.id);
            };
            assert.ok(await start(), 'the rows while dragging');
            const dropIn = (selector) =>
              tree.evaluate(
                (id, inside) => {
                  const row = document.querySelector(`.row[data-id="${id}"]`);
                  const rect = row.querySelector(inside).getBoundingClientRect();
                  window.__drag.dropPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
                },
                d.id,
                selector,
              );
            await dropIn('.title');
            await sleep(300); // nothing is sent
            assert.equal(await of(g.id), '2', 'beside the number nothing happens');
            assert.ok(await start());
            await dropIn('[data-queue-place]');
            // Both wait already: g gets place 3, d moves up.
            assert.ok(
              await waitFor(async () => (await of(d.id)) === '2' && (await of(g.id)) === '3'),
              'g is at the place d had',
            );
            assert.deepEqual((await byUrl('g')).children, below, 'the tree stays');
            // Not by undo, whose notice would cover the rows at the bottom.
            await s.send({ type: 'queue', nodeIds: [g.id], move: 2 });
            assert.ok(await waitFor(async () => (await of(g.id)) === '2'), 'as before');
          }
          await s.send({ type: 'move', nodeId: d.id, targetId: e.id, position: 'before' });
          await s.send({ type: 'move', nodeId: f.id, targetId: g.id, position: 'before' });
          assert.ok(await waitFor(async () => (await byUrl('g')).children.length === 0));
          await s.send({ type: 'clear-queue', nodeId: windowId });
          assert.ok(
            await waitFor(async () => (await of(d.id))?.includes('Opens next')),
            'cleared: d opens next by the order',
          );
          await s.send({ type: 'queue', nodeIds: [e.id], move: 'next' });
          assert.ok(await waitFor(async () => (await byUrl('e'))?.readingMark === true));
        } finally {
          await tree.close();
        }
        await s.send({ type: 'restore', nodeId: windowId });
        const tabId = await waitFor(async () => (await byUrl('e'))?.chromeTabId, {
          timeout: 15000,
        });
        assert.ok(tabId, 'e opened');
        assert.equal((await byUrl('d')).chromeTabId, null, 'd stays saved');
        // e done: the window opens again with f, which takes the mark.
        await s.run((id) => chrome.tabs.remove(id), tabId);
        const f = await waitFor(
          async () => {
            const tab = await byUrl('f');
            return tab?.chromeTabId && tab.readingMark === true ? tab : undefined;
          },
          { timeout: 20000 },
        );
        assert.ok(f, 'f opened with the mark');
        assert.ok(await waitFor(async () => (await byUrl('e')) === undefined), 'e is done');
        // "Close and keep": f stays saved with its mark, for the restart below.
        await s.send({ type: 'save-close', nodeId: windowId });
        assert.ok(
          await waitFor(async () => {
            const tab = await byUrl('f');
            return tab?.chromeTabId === null && tab.readingMark === true;
          }),
          'f saved with its mark',
        );
        markKept = f.id;
      },
    );

    await t.test(
      'Labs: the reading mark follows the tab in front and stays there when the window closes',
      () => markFollowsFront(s, (name) => pages.url(name), plain),
    );

    await t.test(
      'one by one: opening the closed window opens its pinned tabs and its next tab',
      async () => {
        await s.send({
          type: 'import',
          target: 'keep',
          data: backupOf([
            {
              id: 'start',
              name: `Start ${plain}`,
              locked: true,
              nextOnClose: 'order',
              tabs: [
                { id: 'sp', url: pages.url(`startp${plain}`), pinned: true, active: true },
                { id: 'sa', url: pages.url(`starta${plain}`) },
                { id: 'sb', url: pages.url(`startb${plain}`) },
              ],
            },
          ]),
        });
        const byUrl = async (name) =>
          (await s.nodes()).find((n) => n.type === 'tab' && n.url === pages.url(name));
        const pinned = await waitFor(() => byUrl(`startp${plain}`));
        await s.send({ type: 'restore', nodeId: pinned.parentId });
        const next = await waitFor(async () => {
          const [p, a] = [await byUrl(`startp${plain}`), await byUrl(`starta${plain}`)];
          return p?.chromeTabId && a?.chromeTabId ? a : undefined;
        });
        assert.ok(next, 'the pinned tab and the next tab opened');
        const strip = await s.run(
          async (id) =>
            (await chrome.tabs.query({ windowId: id })).map((tab) => [tab.pinned, tab.active]),
          (await s.nodes()).find((n) => n.id === pinned.parentId).chromeWindowId,
        );
        assert.deepEqual(strip, [
          [true, false],
          [false, true],
        ]);
        assert.equal((await byUrl(`startb${plain}`)).chromeTabId, null, 'the other stays saved');
      },
    );

    await t.test(
      'one by one: a tab marked "Open with the window" opens with it at its place and stays saved',
      async () => {
        const page = (id) => pages.url(`with${id}${plain}`);
        await s.send({
          type: 'import',
          target: 'keep',
          data: backupOf([
            {
              id: 'with',
              name: `With ${plain}`,
              locked: true,
              nextOnClose: 'order',
              tabs: ['a', 'm', 'b', 'c'].map((id) => ({ id: `w${id}`, url: page(id) })),
            },
          ]),
        });
        const entry = async (id) =>
          (await s.nodes()).find((n) => n.type === 'tab' && n.url === page(id));
        const m = await waitFor(() => entry('m'));
        const windowId = m.parentId;
        await s.send({ type: 'set-start-tab', nodeIds: [m.id], on: true });
        assert.ok(await waitFor(async () => (await entry('m'))?.startTab === true), 'marked');
        /** The window's tabs in Firefox from left to right, the one in front with a star. */
        const strip = async () => {
          const node = (await s.nodes()).find((n) => n.id === windowId);
          if (node?.chromeWindowId == null) return '';
          const tabs = await s
            .run(
              async (id) =>
                (await browser.tabs.query({ windowId: id })).map((tab) => [tab.url, tab.active]),
              node.chromeWindowId,
            )
            .catch(() => []);
          const name = (url) => ['a', 'm', 'b', 'c'].find((id) => page(id) === url) ?? '?';
          return tabs.map(([url, active]) => `${name(url)}${active ? '*' : ''}`).join(' ');
        };
        const shows = (wanted) =>
          waitFor(async () => (await strip()) === wanted, { timeout: 20000, soft: true });
        const close = async (id) =>
          s.run((tabId) => browser.tabs.remove(tabId), (await entry(id)).chromeTabId);

        await s.send({ type: 'restore', nodeId: windowId });
        assert.ok(await shows('a* m'), `a in front, m at its place: ${await strip()}`);
        await close('a');
        assert.ok(await shows('m b*'), `b opens beside m: ${await strip()}`);
        assert.ok(await waitFor(async () => (await entry('a')) === undefined), 'a is done');
        await close('m');
        assert.ok(await shows('b*'), `m closed alone: ${await strip()}`);
        const kept = await waitFor(async () => {
          const tab = await entry('m');
          return tab?.chromeTabId === null ? tab : undefined;
        });
        assert.equal(kept?.startTab, true, 'm stays saved with its mark');
        assert.equal((await entry('b')).readingMark, true, 'b is being read');
        // Gone again: the tests below find their rows in the part of the tree drawn.
        await s.send({ type: 'delete', nodeId: windowId });
        await waitFor(async () => (await entry('b')) === undefined);
      },
    );

    await t.test(
      'a saved window opens with the tab in front, none created and closed; a refused one as before',
      async () => {
        // From now on, the tabs Firefox creates and the ones it closes (listened to once).
        const watch = () =>
          s.run(() => {
            if (!globalThis.seen) {
              chrome.tabs.onCreated.addListener((tab) => globalThis.seen.created.push(tab.id));
              chrome.tabs.onRemoved.addListener((id) => globalThis.seen.removed.push(id));
            }
            globalThis.seen = { created: [], removed: [] };
          });
        /** Opens the saved window `name`; gives its tabs in Firefox and in the tree. */
        const open = async (name, tabs) => {
          await s.send({
            type: 'import',
            target: 'keep',
            data: backupOf([{ id: name, name: `${name} ${plain}`, tabs }]),
          });
          const w = await waitFor(async () =>
            (await s.nodes()).find((n) => n.type === 'window' && n.name === `${name} ${plain}`),
          );
          await watch();
          await s.send({ type: 'restore', nodeId: w.id });
          const opened = await waitFor(async () => {
            const nodes = await s.nodes();
            // In the tree's order: the stored nodes come in no particular order.
            const entries = descendants(nodes, w.id).filter((n) => n.type === 'tab');
            // Linked, with their own addresses: Firefox reports a tab it just created as
            // about:blank until its page starts to load, and the entry follows that report
            // for the moment.
            return entries.length === tabs.length &&
              entries.every((n, i) => n.chromeTabId && n.url === tabs[i].url)
              ? entries
              : undefined;
          });
          assert.ok(opened, 'every entry has its tab and its address');
          const windowId = (await s.nodes()).find((n) => n.id === w.id).chromeWindowId;
          const browserTabs = await waitFor(async () => {
            const now = await s.run((id) => chrome.tabs.query({ windowId: id }), windowId);
            return now.length === tabs.length ? now : undefined;
          });
          assert.ok(browserTabs, `the window has ${tabs.length} tabs`);
          return { entries: opened, browserTabs, seen: await s.run(() => globalThis.seen) };
        };

        const first = await open('First', [
          { id: 'ffp', url: pages.url(`firstp${plain}`), pinned: true },
          { id: 'ffa', url: pages.url(`firsta${plain}`), active: true },
        ]);
        assert.deepEqual(first.seen.removed, [], 'no tab closed');
        assert.equal(first.seen.created.length, 2);
        // The window came with a, which is in front; p opened to its left.
        const front = first.browserTabs.find((tab) => tab.active);
        assert.equal(front?.id, first.seen.created[0]);
        assert.equal(front.url, pages.url(`firsta${plain}`));
        assert.deepEqual(
          first.browserTabs.map((tab) => [tab.id, tab.pinned]),
          first.entries.map((n) => [n.chromeTabId, n.url === pages.url(`firstp${plain}`)]),
        );

        // Firefox refuses a `file://` address: the window opens empty, the tab as the
        // placeholder page, and the empty tab closes.
        const refused = await open('Refused', [
          { id: 'frf', url: 'file:///tab-bat-refused/first.html' },
          { id: 'fra', url: pages.url(`refuseda${plain}`) },
        ]);
        assert.equal(refused.seen.removed.length, 1, 'the empty tab closed');
        assert.equal(refused.seen.created.length, 3);
        assert.ok(
          await waitFor(async () => {
            const [tab] = await s.run(
              (id) => chrome.tabs.get(id).then((x) => [x.url]),
              refused.entries.find((n) => n.url.startsWith('file:')).chromeTabId,
            );
            return tab.includes('placeholder.html');
          }),
          'the refused tab shows the placeholder page',
        );
      },
    );

    await t.test(
      'a saved window closed before its slow pages come keeps its pages, not blank ones',
      async () => {
        // Unnamed: closed, it goes to the archive, and as a window of blank pages only it
        // would go altogether. The pages answer late, so the tabs are still about:blank (as
        // Firefox reports a tab it just made) when the window closes, longer than any fixed
        // wait, and the window is read again meanwhile.
        const slow = await slowProxy(pages.base);
        slow.state.delay = 60000;
        try {
          const urls = [1, 2, 3].map((i) => `${slow.url}/quick${i}${plain}`);
          await s.send({
            type: 'import',
            target: 'keep',
            data: backupOf([
              { id: 'quick', tabs: urls.map((url, i) => ({ id: `q${i}`, url, title: `Q${i}` })) },
            ]),
          });
          const windowOf = async () => {
            const nodes = await s.nodes();
            const tab = nodes.find((n) => n.type === 'tab' && n.url === urls[0]);
            return tab && nodes.find((n) => n.id === tab.parentId);
          };
          const w = await waitFor(windowOf);
          await s.send({ type: 'restore', nodeId: w.id });
          // All three opened and linked, none with its page yet.
          const opened = await waitFor(async () => {
            const nodes = await s.nodes();
            const node = nodes.find((n) => n.id === w.id);
            const tabs = descendants(nodes, w.id).filter((n) => n.type === 'tab');
            return node?.chromeWindowId && tabs.every((n) => n.chromeTabId) ? node : undefined;
          });
          const blank = (await s.windows()).find((window) => window.id === opened.chromeWindowId);
          assert.deepEqual(
            blank.tabs.map((tab) => tab.url),
            urls.map(() => 'about:blank'),
            'Firefox still says about:blank',
          );
          assert.deepEqual(
            descendants(await s.nodes(), w.id)
              .filter((n) => n.type === 'tab')
              .map((n) => n.url),
            urls,
            'the entries keep their addresses meanwhile',
          );
          // Past the 15 s after which a wait by time alone ended: the focus goes to another
          // window (Firefox reads the window left) and a new tab opens in it (read again).
          await sleep(17000);
          await s.run(async (id) => {
            const all = await chrome.windows.getAll({ windowTypes: ['normal'] });
            const other = all.find((w) => w.id !== id && !w.incognito);
            if (other) await chrome.windows.update(other.id, { focused: true });
          }, opened.chromeWindowId);
          const extra = await s.run(
            (id) => chrome.tabs.create({ windowId: id, active: false }).then((t) => t.id),
            opened.chromeWindowId,
          );
          await tabEventDone(s, extra);
          const still = (await s.windows()).find((window) => window.id === opened.chromeWindowId);
          assert.deepEqual(
            still.tabs.slice(0, 3).map((tab) => tab.url),
            urls.map(() => 'about:blank'),
            'Firefox still says about:blank after the wait',
          );
          const entries = () =>
            descendants(nodes, w.id)
              .filter(
                (n) =>
                  n.type === 'tab' && n.url !== 'about:blank' && !n.url.startsWith('about:newtab'),
              )
              .map((n) => n.url);
          let nodes = await s.nodes();
          assert.deepEqual(entries(), urls, 'the entries keep their addresses after the wait');
          await s.run((id) => chrome.windows.remove(id), opened.chromeWindowId);
          assert.ok(await graceOver(s, w.id), 'closing was decided');
          nodes = await s.nodes();
          const after = nodes.find((n) => n.id === w.id);
          assert.ok(after && after.chromeWindowId === null, 'kept as a closed window');
          assert.deepEqual(entries(), urls);
          assert.deepEqual(
            descendants(nodes, w.id)
              .filter((n) => n.type === 'tab' && urls.includes(n.url))
              .map((n) => n.title),
            ['Q0', 'Q1', 'Q2'],
            'with their titles',
          );
        } finally {
          await slow.close();
        }
      },
    );

    await t.test(
      'one by one: a tab closed beside a pinned tab does not come back with the next',
      async () => {
        await s.send({
          type: 'import',
          target: 'keep',
          data: backupOf([
            {
              id: 'ghost',
              name: `Ghost ${plain}`,
              locked: true,
              nextOnClose: 'order',
              tabs: [
                { id: 'gp', url: pages.url(`ghostp${plain}`), pinned: true, active: true },
                { id: 'ga', url: pages.url(`ghosta${plain}`) },
                { id: 'gb', url: pages.url(`ghostb${plain}`) },
                { id: 'gc', url: pages.url(`ghostc${plain}`) },
                { id: 'gd', url: pages.url(`ghostd${plain}`) },
                { id: 'ge', url: pages.url(`ghoste${plain}`) },
              ],
            },
          ]),
        });
        const withUrl = async (name) =>
          (await s.nodes()).filter((n) => n.type === 'tab' && n.url === pages.url(name));
        const byUrl = async (name) => (await withUrl(name))[0];
        const pinned = await waitFor(() => byUrl(`ghostp${plain}`));
        await s.send({ type: 'restore', nodeId: pinned.parentId });
        const a = await waitFor(async () => (await byUrl(`ghosta${plain}`))?.chromeTabId);
        assert.ok(a, 'the next tab opened');
        // Closed in the browser: B opens in the same window, beside the pinned tab.
        await s.run((id) => chrome.tabs.remove(id), a);
        const b = await waitFor(async () => (await byUrl(`ghostb${plain}`))?.chromeTabId, {
          timeout: 10000,
        });
        assert.ok(b, 'B opened');
        // The read of the window that B's opening brings is done (Firefox may still list A
        // in it): A did not come back with it.
        await tabEventDone(s, b);
        assert.deepEqual(await withUrl(`ghosta${plain}`), [], 'A is not back');
        // The next close, however soon it comes, brings C, since no stray open entry counts as an open tab.
        await s.run((id) => chrome.tabs.remove(id), b);
        const c = await waitFor(async () => (await byUrl(`ghostc${plain}`))?.chromeTabId, {
          timeout: 10000,
        });
        assert.ok(c, 'C opened');
        assert.deepEqual(await withUrl(`ghosta${plain}`), []);
        assert.deepEqual(await withUrl(`ghostb${plain}`), []);
        // C and D deleted together in Tab-Bat: E opens before they go.
        const ids = [];
        for (const name of ['ghostc', 'ghostd']) ids.push((await byUrl(`${name}${plain}`)).id);
        await s.send({
          type: 'batch',
          label: 'Delete',
          messages: ids.map((nodeId) => ({ type: 'delete', nodeId })),
        });
        const e = await waitFor(async () => (await byUrl(`ghoste${plain}`))?.chromeTabId, {
          timeout: 10000,
        });
        assert.ok(e, 'E opened');
        assert.ok(await waitFor(async () => (await byUrl(`ghostd${plain}`)) === undefined));
        // Undo: C is open again, and E stays open as the one entry it is.
        await s.send({ type: 'undo' });
        const back = await waitFor(async () => (await byUrl(`ghostc${plain}`))?.chromeTabId, {
          timeout: 10000,
        });
        assert.ok(back, 'C is open again');
        assert.equal((await byUrl(`ghostd${plain}`))?.chromeTabId, null, 'D is saved again');
        const next = await withUrl(`ghoste${plain}`);
        assert.deepEqual(
          next.map((n) => n.chromeTabId),
          [e],
          'E once, still open',
        );
        // Redo: both go again, and E is still the same open tab.
        await s.send({ type: 'redo' });
        assert.ok(await waitFor(async () => (await byUrl(`ghostc${plain}`)) === undefined));
        assert.equal(await byUrl(`ghostd${plain}`), undefined);
        assert.deepEqual(
          (await withUrl(`ghoste${plain}`)).map((n) => n.chromeTabId),
          [e],
        );
      },
    );

    await t.test(
      'a window reopened with its tabs open at close: a tab opened by hand takes no entry',
      async () => {
        const list = Array.from({ length: 8 }, (_, i) => pages.url(`history${i}${plain}`));
        const tabNode = async (url) =>
          (await s.nodes()).find((n) => n.type === 'tab' && n.url === url);
        const first = await s.run((url) => chrome.windows.create({ url }).then((w) => w.id), list);
        const windowId = await waitFor(async () => {
          const nodes = await s.nodes();
          const window = nodes.find((n) => n.type === 'window' && n.chromeWindowId === first);
          const linked = list.every((url) =>
            nodes.some((n) => n.parentId === window?.id && n.url === url && n.chromeTabId),
          );
          return linked ? window.id : undefined;
        });
        // The last four saved (read later), then the window saved and closed with four open.
        for (const url of list.slice(4)) {
          const tab = await tabNode(url);
          await s.send({ type: 'save-close', nodeId: tab.id });
          await waitFor(async () => (await tabNode(url))?.chromeTabId === null);
        }
        const windowNode = async () => (await s.nodes()).find((n) => n.id === windowId);
        await s.send({ type: 'save-close', nodeId: windowId });
        await waitFor(async () => (await windowNode())?.chromeWindowId === null, {
          timeout: 10000,
        });
        const later = await tabNode(list[4]);

        // As the browser's history brings it back: a window with just those four.
        const again = await s.run(
          (url) => chrome.windows.create({ url }).then((w) => w.id),
          list.slice(0, 4),
        );
        await waitFor(async () => (await windowNode())?.chromeWindowId === again, {
          timeout: 10000,
        });
        const byHand = await s.run(
          (id, url) => chrome.tabs.create({ windowId: id, url, active: false }).then((t) => t.id),
          again,
          list[4],
        );
        await waitFor(async () => (await s.nodes()).some((n) => n.chromeTabId === byHand));
        assert.equal((await s.nodes()).find((n) => n.id === later.id)?.chromeTabId, null);
        await s.run((id) => chrome.tabs.remove(id), byHand);
        await waitFor(async () => !(await s.nodes()).some((n) => n.chromeTabId === byHand));
        const entry = (await s.nodes()).find((n) => n.id === later.id);
        assert.ok(entry, 'the saved entry is still there');
        assert.equal(entry.chromeTabId, null);
        // Closed, and seen closed: its open tabs go to the archive as a window of their own.
        // Until Tab-Bat has stored that, the next steps would still find the window open, and
        // the archived window would come in among their top level.
        await s.run((id) => chrome.windows.remove(id), again);
        await waitFor(
          async () => {
            const nodes = await s.nodes();
            const archived = nodes.find((n) => n.type === 'tab' && n.url === list[0])?.parentId;
            return (
              nodes.find((n) => n.id === windowId)?.chromeWindowId === null &&
              archived !== windowId &&
              nodes.find((n) => n.id === archived)?.archivedAt
            );
          },
          { timeout: 10000 },
        );
      },
    );

    await t.test(
      '"Add link to", "Add this page to" and "Move this tab to" offer the open window',
      async () => {
        // The window of the first step, open throughout: not whichever stored window comes first.
        const nodes = await s.nodes();
        const tab = nodes.find((n) => n.type === 'tab' && n.url === pages.url(plain));
        const window = nodes.find((n) => n.id === tab.parentId && n.chromeWindowId !== null);
        assert.ok(window, 'the window of the first step is open');
        // `menus.update` fails for an entry that is not there.
        const has = (id) =>
          s.run(
            (entry) =>
              browser.menus.update(entry, {}).then(
                () => true,
                () => false,
              ),
            id,
          );
        assert.ok(await waitFor(() => has(`tb-link:open:t:${window.id}`)), 'entry of the window');
        // Each waited for: the menu may be built again between two of them (removed, then
        // created anew), as after any change of the tree.
        assert.ok(await waitFor(() => has('tb-link:find')), 'and "Find a target …"');
        for (const old of ['tb-pages', 'tb-page', 'tb-move']) {
          assert.equal(await has(old), false, `${old} of earlier versions is not there`);
        }
      },
    );

    await t.test('the tree draws only the rows near the view', async () => {
      await manyImported();
      const tree = await s.extensionPage('tree.html');
      const rows = () => tree.$$eval('.tree .row[data-id]', (all) => all.length);
      assert.ok(await waitFor(async () => (await rows()) > 10), 'rows are drawn');
      const all = MANY * (MANY_TABS + 1);
      assert.ok((await rows()) < all / 2, `only some rows in the page (${await rows()} of ${all})`);
      // Scrolled to the end: the last rows are drawn there.
      await tree.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const last = `Firefox ${MANY - 1}-${MANY_TABS - 1}`;
      assert.ok(
        await waitFor(() =>
          tree.$$eval(
            '.tree .row',
            (all, title) => all.some((row) => row.textContent.includes(title)),
            last,
          ),
        ),
        'the last row is drawn at the end',
      );
      // Opening and closing the ⋯ menu, whose focus is in the top that stays in place,
      // leaves the list where it is.
      const at = await tree.evaluate(async () => {
        window.scrollTo(0, Math.round(document.documentElement.scrollHeight / 2));
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
        return window.scrollY;
      });
      assert.ok(at > 1000, `scrolled into the middle (${at} px)`);
      const settled = () =>
        tree.evaluate(async () => {
          for (let i = 0; i < 3; i++) {
            await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
          }
          return { y: window.scrollY, focus: document.activeElement?.className ?? '' };
        });
      await tree.click('.menu-button');
      const opened = await settled();
      assert.ok(!opened.focus.includes('menu-button'), 'the focus went into the menu');
      assert.equal(opened.y, at, 'the list stays while the menu opens');
      await tree.keyboard.press('Escape');
      const closed = await settled();
      assert.ok(closed.focus.includes('menu-button'), 'the focus is back on the button');
      assert.equal(closed.y, at, 'the list stays while the menu closes');
      // Entries on the move (Ctrl+X): each row the arrow keys reach shows above the notice
      // that floats at the bottom meanwhile.
      await tree.evaluate(() => {
        const rows = [...document.querySelectorAll('.tree .row[data-id] .main')];
        rows.find((row) => row.getBoundingClientRect().top > window.innerHeight / 3)?.focus();
      });
      await tree.keyboard.down('Control');
      await tree.keyboard.press('x');
      await tree.keyboard.up('Control');
      await tree.waitForSelector('.notice');
      const covered = [];
      for (let i = 0; i < 40; i++) {
        await tree.keyboard.press('ArrowDown');
        const clear = await tree.evaluate(() => {
          const active = document.activeElement;
          const box = active.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return Boolean(hit && active.contains(hit));
        });
        if (!clear) covered.push(i);
      }
      assert.deepEqual(covered, [], 'no row the arrow keys reach is under the notice');
      await tree.keyboard.press('Escape');
      await tree.close();
      assert.deepEqual(await s.pageErrors(), [], 'no errors in the tree page');
    });

    await t.test('dragging: the gap, the label, scrolling at the edge', async () => {
      await manyImported();
      await s.setStorage({ language: 'en' });
      const tree = await s.extensionPage('tree.html');
      try {
        assert.ok(
          await waitFor(async () => (await tree.$$('.tree .row[data-id]')).length > 10),
          'rows are drawn',
        );
        await syntheticDrag(tree);
        // Three tabs one after the other in a window drawn near the top.
        // Three tabs in view: the list may still be drawing its rows for its height.
        const [a, b, c] = await waitFor(() =>
          tree.evaluate(() => {
            const rows = [...document.querySelectorAll('.tree .row[data-id]')];
            const title = (row) => row.textContent.trim();
            for (let i = 0; i + 3 < rows.length; i++) {
              if (/^Firefox \d+-0/.test(title(rows[i]))) {
                return [1, 2, 3].map((k) => rows[i + k].dataset.id);
              }
            }
            return undefined;
          }),
        );
        const titleOf = async (id) => (await s.nodes()).find((node) => node.id === id).title;
        const after = `After ›${await titleOf(b)}‹`;
        // The top of the third is the gap below the second: one mark, and the label says so.
        await tree.evaluate((id) => window.__drag.start(id), a);
        await tree.evaluate((id) => window.__drag.over(id, 0.1), c);
        const label = () =>
          tree.evaluate(() => document.querySelector('[data-drop-label]')?.textContent.trim());
        assert.ok(
          await waitFor(async () => (await label()) === after),
          'the label names the place',
        );
        const announced = await tree.evaluate(() =>
          document.querySelector('[data-drop-announce]')?.textContent.trim(),
        );
        assert.equal(announced, after, 'screen readers hear the same');
        assert.ok(await tree.$(`.row[data-id="${b}"].drop-after`), 'the mark below the second');
        assert.equal(await tree.$(`.row[data-id="${c}"].drop-before`), null, 'one mark only');
        await tree.evaluate((id) => window.__drag.drop(id, 0.1), c);
        const order = async () => {
          const nodes = await s.nodes();
          const parentId = nodes.find((node) => node.id === a).parentId;
          return nodes.find((node) => node.id === parentId).children;
        };
        assert.ok(
          await waitFor(async () => {
            const now = await order();
            return now.indexOf(a) === now.indexOf(b) + 1 && now.indexOf(c) === now.indexOf(a) + 1;
          }),
          'the tab landed in the gap',
        );
        await s.send({ type: 'move', nodeId: a, targetId: b, position: 'before' });
        assert.ok(
          await waitFor(async () => {
            const now = await order();
            return now.indexOf(a) === now.indexOf(b) - 1;
          }),
          'and back',
        );

        // Held at the bottom edge, the list scrolls (the page's own events: Firefox does not
        // scroll for them by itself).
        await tree.evaluate(() => window.scrollTo(0, 0));
        await tree.evaluate((id) => window.__drag.start(id), a);
        const height = await tree.evaluate(() => window.innerHeight);
        for (let i = 0; i < 10; i++) {
          await tree.evaluate((y) => window.__drag.overPoint(100, y), height - 6);
          await sleep(100);
        }
        const scrolled = await tree.evaluate(() => window.scrollY);
        await tree.evaluate(() => window.__drag.end());
        assert.ok(scrolled > 200, `the list scrolled (${scrolled} px)`);
      } finally {
        await tree.close();
      }
      assert.deepEqual(await s.pageErrors(), [], 'no errors in the tree page');
    });

    await t.test('dragging from one view over another is refused, a link comes in', async () => {
      await manyImported();
      await s.setStorage({ language: 'en' });
      const tree = await s.extensionPage('tree.html');
      const panel = await s.extensionPage('tree.html?panel=1');
      try {
        for (const view of [tree, panel]) {
          assert.ok(
            await waitFor(async () => (await view.$$('.tree .row[data-id]')).length > 10),
            'rows are drawn',
          );
          await syntheticDrag(view);
        }
        // A saved tab both views have drawn.
        const saved = async (view) => {
          const shown = await view.evaluate(() =>
            [...document.querySelectorAll('.tree .row[data-id]')].map((row) => row.dataset.id),
          );
          const nodes = await s.nodes();
          return nodes
            .filter((n) => shown.includes(n.id) && /^Firefox \d+-[12]/.test(n.title ?? ''))
            .map((n) => n.id);
        };
        const label = (view) =>
          view.evaluate(() => document.querySelector('[data-drop-label]')?.textContent.trim());
        for (const view of [tree, panel]) {
          assert.ok(await waitFor(async () => (await saved(view)).length > 1), 'saved tabs shown');
        }
        for (const [from, to] of [
          [tree, panel],
          [panel, tree],
        ]) {
          const [dragged] = await saved(from);
          const target = (await saved(to)).at(-1);
          const count = (await s.nodes()).length;
          const carried = await from.evaluate((id) => {
            window.__drag.start(id);
            return window.__drag.carried();
          }, dragged);
          await to.evaluate((items) => window.__drag.enter(items), carried);
          await to.evaluate((id) => window.__drag.over(id, 0.9), target);
          assert.ok(
            await waitFor(async () => (await label(to)) === 'Drag within one Tab-Bat view only'),
            'the label says why',
          );
          await to.evaluate((id) => window.__drag.drop(id, 0.9), target);
          await from.evaluate(() => window.__drag.end());
          // A fixed wait: what is asserted is that nothing is added.
          await sleep(1000);
          assert.equal((await s.nodes()).length, count, 'nothing added');
        }
        const url = 'https://dropped.example.com/';
        await panel.evaluate((u) => window.__drag.enter([['text/uri-list', u]]), url);
        await panel.evaluate((id) => window.__drag.drop(id, 0.9), (await saved(panel)).at(-1));
        assert.ok(
          await waitFor(async () => (await s.nodes()).some((n) => n.url === url)),
          'a link from outside comes in',
        );
      } finally {
        await tree.close();
        await panel.close();
      }
      assert.deepEqual(await s.pageErrors(), [], 'no errors in the tree page');
    });

    await t.test('dragging: the placeholder, the landing block, the chip', async () => {
      await manyImported();
      await s.setStorage({ language: 'en' });
      await s.setStorage({ dropPreview: 'placeholder', dropBlock: 'barTint' });
      const tree = await s.extensionPage('tree.html');
      try {
        assert.ok(
          await waitFor(async () => (await tree.$$('.tree .row[data-id]')).length > 10),
          'rows are drawn',
        );
        await syntheticDrag(tree);
        await tree.evaluate(() => {
          window.chips = [];
          const own = DataTransfer.prototype.setDragImage;
          DataTransfer.prototype.setDragImage = function (element, x, y) {
            const icon = element.querySelector('.drag-chip-icon');
            window.chips.push({
              inPage: element.isConnected,
              text: element.textContent.trim(),
              // Only pixels already drawn count: the browser takes the picture at once.
              iconDrawn:
                icon instanceof HTMLCanvasElement &&
                icon
                  .getContext('2d')
                  .getImageData(0, 0, icon.width, icon.height)
                  .data.some((value, i) => i % 4 === 3 && value > 0),
            });
            return own.call(this, element, x, y);
          };
        });
        // Three tabs in view: the list may still be drawing its rows for its height.
        const [a, b, c] = await waitFor(() =>
          tree.evaluate(() => {
            const rows = [...document.querySelectorAll('.tree .row[data-id]')];
            const title = (row) => row.textContent.trim();
            for (let i = 0; i + 3 < rows.length; i++) {
              if (/^Firefox \d+-0/.test(title(rows[i]))) {
                return [1, 2, 3].map((k) => rows[i + k].dataset.id);
              }
            }
            return undefined;
          }),
        );
        const nodes = await s.nodes();
        const titleOf = (id) => nodes.find((node) => node.id === id).title;
        const windowId = nodes.find((node) => node.id === a).parentId;
        // The chip: in the page while the browser takes its picture, gone right after; with
        // the row's icon on the first drag already. The tabs here have no icon of their own
        // (Firefox has no favicon store), so the row gets a loaded one for this.
        await tree.$eval(`.row[data-id="${a}"] .favicon`, async (square) => {
          const icon = document.createElement('img');
          icon.className = 'favicon';
          icon.src =
            'data:image/svg+xml,' +
            encodeURIComponent(
              '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="red"/></svg>',
            );
          await icon.decode();
          square.before(icon);
        });
        await tree.evaluate((id) => window.__drag.start(id), a);
        const chips = await tree.evaluate(() => window.chips);
        assert.deepEqual(chips, [{ inPage: true, text: titleOf(a), iconDrawn: true }]);
        assert.ok(
          await waitFor(async () => (await tree.$('[data-drag-chip]')) === null),
          'the chip is taken out again',
        );
        // The top of the third: a placeholder before it, no icon.
        await tree.evaluate((id) => window.__drag.over(id, 0.1), c);
        assert.ok(
          await waitFor(async () => Boolean(await tree.$('[data-drop-ghost] .ghost-row.slot'))),
          'a slot where the tab lands',
        );
        assert.equal(await tree.$('[data-drop-ghost] img, [data-drop-ghost] svg'), null);
        // After a moment, the window it lands in shows its bar and light tint.
        assert.ok(
          await waitFor(async () =>
            tree.evaluate(
              (id) =>
                Boolean(
                  document
                    .querySelector(`.row[data-id="${id}"]`)
                    ?.closest('li.in-block')
                    ?.querySelector('.block-bar'),
                ) && document.querySelector('li.in-block .block-tint.light') !== null,
              windowId,
            ),
          ),
          'the landing block',
        );
        await tree.evaluate((id) => window.__drag.drop(id, 0.1), c);
        const order = async () => {
          const now = await s.nodes();
          return now.find((node) => node.id === windowId).children;
        };
        assert.ok(
          await waitFor(async () => {
            const now = await order();
            return now.indexOf(a) === now.indexOf(b) + 1 && now.indexOf(c) === now.indexOf(a) + 1;
          }),
          'the tab landed in the placeholder',
        );
        assert.ok(
          await waitFor(
            async () => (await tree.$$('li.flat.in-block, [data-drop-ghost]')).length === 0,
          ),
          'nothing of the drag is left',
        );
        await s.send({ type: 'move', nodeId: a, targetId: b, position: 'before' });
        assert.ok(
          await waitFor(async () => {
            const now = await order();
            return now.indexOf(a) === now.indexOf(b) - 1;
          }),
          'and back',
        );
      } finally {
        await tree.close();
        await s.setStorage({ dropPreview: 'off', dropBlock: 'off' });
      }
      assert.deepEqual(await s.pageErrors(), [], 'no errors in the tree page');
    });

    await t.test('a section sorted once by name from its heading, and undone', async () => {
      await manyImported();
      // The interface in English: the test reads the menu's labels.
      await s.setStorage({ language: 'en' });
      const nodes = await s.nodes();
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const top = () => s.nodes().then((all) => all.find((n) => n.type === 'root').children);
      // Three of the imported windows, in their order, named out of order; a section above.
      const imported = (await top()).filter((id) =>
        byId.get(byId.get(id)?.children?.[0])?.title?.startsWith('Firefox '),
      );
      assert.ok(imported.length >= 3, `three saved windows to sort (${imported.length})`);
      const [a, b, c] = imported;
      await s.send({
        type: 'batch',
        label: 'Rename',
        messages: [
          { type: 'rename', nodeId: a, name: 'Gamma' },
          { type: 'rename', nodeId: b, name: 'alpha' },
          { type: 'rename', nodeId: c, name: 'Beta' },
        ],
      });
      const section = 'firefox-sort-section';
      await s.send({
        type: 'insert',
        node: { id: section, type: 'separator', text: 'Sorted' },
        parentId: 'root',
      });
      await s.send({ type: 'move', nodeId: section, targetId: a, position: 'before', alone: true });
      const following = async (id) => {
        const ids = await top();
        return ids.slice(ids.indexOf(id) + 1, ids.indexOf(id) + 4);
      };
      assert.ok(
        await waitFor(
          async () => JSON.stringify(await following(section)) === JSON.stringify([a, b, c]),
        ),
        'the section above the three windows',
      );
      const original = await top();
      const tree = await s.extensionPage('tree.html');
      // The heading focused, then the keys only: Shift+F10 (WebDriver BiDi has no menu
      // key), ↓ and Enter.
      await focusRow(tree, section);
      await tree.keyboard.down('Shift');
      await tree.keyboard.press('F10');
      await tree.keyboard.up('Shift');
      await chooseByKeys(tree, {
        entry: 'Sort windows ›',
        first: 'By name (A to Z)',
        choice: 'By name (A to Z)',
      });
      assert.ok(
        await waitFor(
          async () => JSON.stringify(await following(section)) === JSON.stringify([b, c, a]),
        ),
        'alpha, Beta, Gamma: case does not count',
      );
      // Before the section, nothing moved.
      const now = await top();
      assert.deepEqual(
        now.slice(0, now.indexOf(section)),
        original.slice(0, original.indexOf(section)),
      );
      // The other way round, its own entry, by the keys too.
      await focusRow(tree, section);
      await tree.keyboard.down('Shift');
      await tree.keyboard.press('F10');
      await tree.keyboard.up('Shift');
      await chooseByKeys(tree, {
        entry: 'Sort windows ›',
        first: 'By name (A to Z)',
        choice: 'By name (Z to A)',
      });
      assert.ok(
        await waitFor(
          async () => JSON.stringify(await following(section)) === JSON.stringify([a, c, b]),
        ),
        'Gamma, Beta, alpha: Z to A',
      );
      await s.send({ type: 'undo' });
      await s.send({ type: 'undo' });
      assert.ok(
        await waitFor(async () => JSON.stringify(await top()) === JSON.stringify(original)),
        'one undo step for each sort takes them back',
      );
      await tree.close();
      assert.deepEqual(await s.pageErrors(), [], 'no errors in the tree page');
    });

    await t.test('the state filter shows only the open window; Esc clears it', async () => {
      await manyImported();
      let tree = await s.extensionPage('tree.html');
      const titles = () =>
        tree.$$eval('.tree .row[data-id]', (all) => all.map((row) => row.textContent));
      assert.ok(
        await waitFor(async () => (await titles()).some((text) => text.includes('Firefox 0-'))),
        'the saved windows show',
      );
      await tree.click('.state-filter > button');
      await tree.waitForSelector('.state-items');
      const items = await tree.$$('.state-items [role="menuitemradio"]');
      // "Only open".
      await items[1].click();
      assert.ok(
        await waitFor(async () => {
          const rows = await titles();
          return rows.length > 0 && !rows.some((text) => text.includes('Firefox '));
        }),
        'only open windows show',
      );
      assert.ok(
        (await titles()).some((text) => text.includes(plain)),
        'the open tab shows',
      );
      // The filter shows the open window folded as it is: ← folds it, → unfolds it again.
      // (Other windows' tabs and the window's own name may hold the text too: one tab row.)
      const [tabId, windowId] = await tree.$$eval(
        '.tree .row[data-id]',
        (all, text) => {
          const at = all.findIndex(
            (row) => !row.matches('.window') && row.textContent.includes(text),
          );
          const owner = all
            .slice(0, at)
            .reverse()
            .find((row) => row.matches('.window'));
          return [all[at]?.dataset.id, owner?.dataset.id];
        },
        plain,
      );
      assert.ok(tabId && windowId, 'the open tab and its window have rows');
      await (await tree.waitForSelector(`.row[data-id="${windowId}"] .main`)).focus();
      const tabShows = async () => (await tree.$(`.row[data-id="${tabId}"]`)) !== null;
      await tree.keyboard.press('ArrowLeft');
      assert.ok(await waitFor(async () => !(await tabShows())), '← folds the window');
      await tree.keyboard.press('ArrowRight');
      assert.ok(await waitFor(tabShows), '→ unfolds it again');
      await tree.focus('.search input');
      await tree.keyboard.press('Escape');
      assert.ok(
        await waitFor(async () => (await titles()).some((text) => text.includes('Firefox 0-'))),
        'Esc shows everything again',
      );
      assert.equal(await tree.$('.state-filter > button.on'), null, 'the filter is off');

      // Following the active tab: a saved tab opened under "Only saved" comes to the front and
      // is open now, so the filter hides it; the filter stays on.
      await tree.evaluate(() => localStorage.setItem('tab-bat:follow-active', 'true'));
      await tree.close();
      tree = await s.extensionPage('tree.html');
      await tree.waitForSelector('.tree .row[data-id]');
      await tree.click('.state-filter > button');
      await tree.waitForSelector('.state-items');
      await (await tree.$$('.state-items [role="menuitemradio"]'))[2].click();
      const label = () =>
        tree.$eval('.state-filter > button', (button) => button.getAttribute('aria-label'));
      assert.ok(await waitFor(async () => (await label()) === 'Filter by state: Only saved'));
      const saved = (await s.nodes()).find((n) => n.title === 'Firefox 1-0');
      await noteActive(tree);
      await s.send({ type: 'restore', nodeId: saved.id });
      assert.ok(
        await waitFor(async () => (await s.nodes()).find((n) => n.id === saved.id)?.chromeTabId),
        'the saved tab opened',
      );
      await activeTold(tree, saved.id);
      assert.equal(await label(), 'Filter by state: Only saved', 'following leaves the filter on');
      assert.equal(await tree.$(`.row[data-id="${saved.id}"]`), null, 'the opened tab is hidden');
      await tree.focus('.search input');
      await tree.keyboard.press('Escape');
      assert.ok(await waitFor(async () => (await label()) === 'Filter by state'));
      await tree.evaluate(() => localStorage.setItem('tab-bat:follow-active', 'false'));
      await tree.close();
      assert.deepEqual(await s.pageErrors(), [], 'no errors in the tree page');
    });

    await t.test('"Move ›" → "Find a target …": the window picked gets the tab', async () => {
      await s.setStorage({ language: 'en' });
      const openWith = (url) =>
        s.run((u) => chrome.windows.create({ url: u, focused: false }).then((w) => w.id), url);
      const targetWindowId = await openWith(pages.url('ff-move-target'));
      const pickedWindowId = await openWith(pages.url('ff-move-picked'));
      const target = await waitFor(async () =>
        (await s.nodes()).find((n) => n.type === 'window' && n.chromeWindowId === targetWindowId),
      );
      await s.send({ type: 'rename', nodeId: target.id, name: 'Picked target' });
      const tab = await waitFor(async () =>
        (await s.nodes()).find(
          (n) => n.type === 'tab' && n.title === 'ff-move-picked' && n.chromeTabId !== null,
        ),
      );
      const tree = await s.extensionPage('tree.html');
      // The row focused, then the keys only: Shift+F10, ↓ and Enter, as a person would.
      await focusRow(tree, tab.id);
      await tree.keyboard.down('Shift');
      await tree.keyboard.press('F10');
      await tree.keyboard.up('Shift');
      await chooseByKeys(tree, {
        entry: 'Move ›',
        first: 'With a click (instead of dragging)',
        choice: 'Find a target …',
      });
      const field = await tree.waitForSelector('.quick-overlay input', { timeout: 10000 });
      await field.type('Picked target');
      await tree.waitForFunction(() =>
        [...document.querySelectorAll('.quick-overlay [role="option"]')].some((option) =>
          option.textContent.includes('Picked target'),
        ),
      );
      await tree.keyboard.press('Enter');
      assert.ok(
        await waitFor(
          async () => (await s.nodes()).find((n) => n.id === tab.id)?.parentId === target.id,
        ),
        'in the window picked, in the tree',
      );
      assert.ok(
        await waitFor(async () =>
          (await s.run((id) => chrome.tabs.query({ windowId: id }), targetWindowId)).some(
            (x) => x.id === tab.chromeTabId,
          ),
        ),
        'and in the browser',
      );
      // The keyboard goes on from the moved row, and the move is said.
      const after = () =>
        tree.evaluate(() => ({
          row: document.activeElement.closest('.row')?.dataset.id,
          said: document.querySelector('.floating [role="status"] span')?.textContent,
        }));
      await waitFor(async () => (await after()).row === tab.id, { soft: true });
      assert.deepEqual(await after(), {
        row: tab.id,
        said: 'Tab moved to “Picked target”.',
      });
      await tree.close();
      for (const id of [targetWindowId, pickedWindowId]) {
        await s.run((windowId) => chrome.windows.remove(windowId).catch(() => undefined), id);
      }
      // Closed in the tree too, a moment later: the next step counts the open windows.
      await waitFor(async () =>
        (await s.viewNodes()).every(
          (n) => n.chromeWindowId !== targetWindowId && n.chromeWindowId !== pickedWindowId,
        ),
      );
      assert.deepEqual(await s.pageErrors(), [], 'no errors in the tree page');
    });

    await t.test(
      'the head shows open/all, its tooltip the sentence a screen reader reads',
      async () => {
        const tree = await s.extensionPage('tree.html');
        await tree.waitForSelector('.toolbar .overview');
        const version = await s.run(() => chrome.runtime.getManifest().version);
        const matches = async (until) => {
          const counts = headNumbers(await s.viewNodes());
          const seen = await headSeen(tree);
          return until(counts) &&
            seen.shown.join(' ') ===
              `${counts.openWindows}/${counts.windows} ${counts.openTabs}/${counts.tabs}` &&
            seen.hidden === 'true' &&
            // In English since the sorted section's step above.
            seen.label === headSentence(counts, 'en') &&
            seen.title === `${seen.label}\nTab-Bat ${version}`
            ? counts
            : undefined;
        };
        const before = await waitFor(() => matches(() => true), { timeout: 15000 });
        assert.ok(
          before,
          `the head shows the tree's numbers: ${JSON.stringify(await headSeen(tree))}`,
        );
        const windowId = await s.run(
          (url) => chrome.windows.create({ url }).then((w) => w.id),
          pages.url(`head${plain}`),
        );
        assert.ok(
          await waitFor(() => matches((c) => c.openWindows === before.openWindows + 1), {
            timeout: 15000,
          }),
          'a window opening counts at once',
        );
        await s.run((id) => chrome.windows.remove(id), windowId);
        await tree.close();
        assert.deepEqual(await s.pageErrors(), [], 'no errors in the tree page');
      },
    );

    await t.test('reordering and merging open windows, undone: the same tabs, moved', async () => {
      // A window an earlier step closed becomes a step of its own only after the grace period:
      // in between a move and its undo, that one would be taken back.
      await waitFor(async () => {
        const open = await s.run(() =>
          chrome.windows.getAll().then((all) => all.map((window) => window.id)),
        );
        return (await s.nodes()).every(
          (n) =>
            n.type !== 'window' || n.chromeWindowId === null || open.includes(n.chromeWindowId),
        );
      });
      const make = async (prefix) => {
        const windowId = await s.run(
          (urls) => chrome.windows.create({ url: urls, focused: false }).then((w) => w.id),
          ['a', 'b', 'c'].map((n) => pages.url(`${prefix}-${n}`)),
        );
        const node = await waitFor(async () => {
          const now = await s.nodes();
          const found = now.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
          return found && descendants(now, found.id).length === 3 ? found : undefined;
        });
        const nodes = descendants(await s.nodes(), node.id);
        assert.ok(nodes.every((n) => n.chromeTabId !== null));
        return { id: node.id, nodes, tabs: nodes.map((n) => n.chromeTabId) };
      };
      /** The open tabs of a window's entry: in the browser, and in the tree. */
      const now = async (id) => {
        const nodes = await s.nodes();
        const windowId = nodes.find((n) => n.id === id)?.chromeWindowId;
        const strip =
          windowId == null
            ? []
            : await s.run(
                (w) =>
                  chrome.tabs.query({ windowId: w }).then(
                    (tabs) => tabs.map((tab) => `${tab.id}${tab.pinned ? ' pinned' : ''}`),
                    () => [],
                  ),
                windowId,
              );
        return { strip, tree: descendants(nodes, id).map((n) => n.id) };
      };
      const shows = async (id, strip, tree) => {
        const wanted = JSON.stringify({ strip: strip.map(String), tree });
        await waitFor(async () => JSON.stringify(await now(id)) === wanted, { soft: true });
        assert.equal(JSON.stringify(await now(id)), wanted);
      };
      const one = await make('ff-order');
      const [a, b, c] = one.tabs;
      const [na, nb, nc] = one.nodes.map((n) => n.id);
      await s.send({ type: 'move', nodeId: na, targetId: nc, position: 'after' });
      await shows(one.id, [b, c, a], [nb, nc, na]);
      await s.send({ type: 'undo' });
      await shows(one.id, [a, b, c], [na, nb, nc]);
      await s.send({ type: 'redo' });
      await shows(one.id, [b, c, a], [nb, nc, na]);
      await s.send({ type: 'undo' });
      await shows(one.id, [a, b, c], [na, nb, nc]);

      const two = await make('ff-into');
      await s.send({ type: 'rename', nodeId: one.id, name: 'ff merged' });
      await s.run((id) => chrome.tabs.update(id, { pinned: true }), a);
      await shows(one.id, [`${a} pinned`, b, c], [na, nb, nc]);
      for (const message of [
        { type: 'move', nodeId: one.id, targetId: two.id, position: 'inside' },
        { type: 'redo' },
      ]) {
        await s.send(message);
        assert.ok(
          await waitFor(async () => !(await s.nodes()).some((n) => n.id === one.id)),
          'nothing of the merged window is left',
        );
        assert.equal((await now(two.id)).tree.length, 6);
        await s.send({ type: 'undo' });
        await shows(one.id, [`${a} pinned`, b, c], [na, nb, nc]);
        await shows(
          two.id,
          two.tabs,
          two.nodes.map((n) => n.id),
        );
        assert.equal((await s.nodes()).find((n) => n.id === one.id).name, 'ff merged');
      }
      for (const id of [one.id, two.id]) await s.send({ type: 'delete', nodeId: id });
      await waitFor(async () => (await s.nodes()).every((n) => n.id !== one.id && n.id !== two.id));
    });

    await t.test('a private window is shown, but stored nowhere', async () => {
      const privateId = await s.run(
        (url) => chrome.windows.create({ url, incognito: true }).then((w) => w.id),
        pages.url(secret),
      );
      // Seen by Tab-Bat: the tree view shows it.
      assert.ok(await viewSaw(secret), 'the tree view shows the private window');
      await s.run((id) => chrome.windows.remove(id), privateId);
      // Stored after it closed: a backup, the work of the close before it in the queue.
      await s.send({ type: 'backup-now' });
      const places = await waitFor(async () => {
        const now = await everything();
        return placesWith(now, plain).includes('tab-bat/backups') ? now : undefined;
      });
      assert.ok(places, 'the backup holds the normal window (the check sees a leak)');
      assert.ok(placesWith(places, plain).includes('tab-bat/nodes'));
      assert.deepEqual(placesWith(places, secret), [], 'the private address is nowhere');
    });

    await t.test(
      'the toolbar badge: the open tabs when switched on, "!" for the sync',
      async () => {
        const badge = () => s.run(() => chrome.action.getBadgeText({}));
        const badgeIs = async (wanted) => {
          const shown = await waitFor(async () => (await badge()) === wanted, { soft: true });
          assert.equal(shown ? wanted : await badge(), wanted);
        };
        await badgeIs('');
        // Counted only once no window is closing: the window an earlier step closed keeps its
        // tabs open in the tree for the grace period, and the count drops by them after it.
        const settled = await waitFor(async () => {
          const nodes = await s.viewNodes();
          if (nodes.some((n) => n.type === 'window' && n.closingSince !== undefined)) {
            return undefined;
          }
          return nodes.filter((n) => n.type === 'tab' && n.chromeTabId !== null).length;
        });
        assert.ok(settled, 'no window is still closing');
        await s.setStorage({ badgeTabs: true });
        await badgeIs(String(settled));
        const start = settled;
        // A tab of a private window counts, as Tab-Bat shows it.
        const privateId = await s.run(
          (url) => chrome.windows.create({ url, incognito: true }).then((w) => w.id),
          pages.url(`badge${secret}`),
        );
        await badgeIs(String(start + 1));
        await s.run((id) => chrome.windows.remove(id), privateId);
        await badgeIs(String(start));
        // A storage location that cannot be reached, its problem in the status: "!" first.
        const sync = {
          target: 'webdav',
          connected: ['webdav'],
          url: 'http://127.0.0.1:9/',
          user: '',
          password: '',
          folder: 'Tab-Bat',
          machineName: '',
          encryption: 'key',
        };
        await s.setStorage({
          sync,
          syncStatus: { error: 'no-access', errors: { webdav: 'no-access' }, failedAt: Date.now() },
        });
        await badgeIs('!');
        // The tooltip says what the sync icon in the Tab-Bat window says: the place by its
        // kind, what failed, since when (unless the round the setup starts has written a
        // problem of no place first); no address, nothing private, no hint about the click.
        const title = () => s.run(() => chrome.action.getTitle({}));
        const problemTitle = await waitFor(async () => {
          const shown = await title();
          return /^(Sync problem|Problem beim Abgleich)\.\n\S/.test(shown) ? shown : undefined;
        });
        assert.match(problemTitle, /^(Sync problem|Problem beim Abgleich)\.\n\S/);
        assert.doesNotMatch(problemTitle, /click|klick/i);
        assert.ok(!problemTitle.includes('127.0.0.1'), problemTitle);
        assert.ok(!problemTitle.includes(secret), problemTitle);
        await s.setStorage({ sync: { ...sync, target: 'off', connected: [] }, badgeTabs: false });
        await badgeIs('');
        const usual = await s.run(() => chrome.i18n.getMessage('actionTitle'));
        assert.ok(await waitFor(async () => (await title()) === usual, { soft: true }));
      },
    );

    // The prompt itself cannot be answered headless; here: Firefox knows the consent, it is
    // not given at install, and the request the settings make (address and consent in one)
    // gets past the check of its shape and stops only for want of a click.
    await t.test(
      'the consent to send browsing activity: not given, asked with the address',
      async () => {
        const consent = { data_collection: ['browsingActivity'] };
        assert.equal(await s.run((c) => chrome.permissions.contains(c), consent), false);
        const all = await s.run(() => chrome.permissions.getAll());
        assert.deepEqual(all.data_collection, [], 'Firefox has the built-in data consent');
        const refused = await s.run(
          (c) =>
            chrome.permissions.request({ origins: ['https://dav.example.com/*'], ...c }).then(
              () => 'granted',
              (error) => String(error?.message ?? error),
            ),
          consent,
        );
        assert.match(refused, /user input/i, 'only the missing click stops it');
      },
    );

    // scripting is optional (Firefox accepts it there): not given at install, and the request
    // of the page search (all pages and scripting in one) stops only for want of a click.
    await t.test(
      'the page search: scripting optional, asked with the access to all pages',
      async () => {
        const access = { origins: ['<all_urls>'], permissions: ['scripting'] };
        assert.equal(
          await s.run(() => chrome.permissions.contains({ permissions: ['scripting'] })),
          false,
        );
        const refused = await s.run(
          (a) =>
            chrome.permissions.request(a).then(
              () => 'granted',
              (error) => String(error?.message ?? error),
            ),
          access,
        );
        assert.match(refused, /user input/i, 'only the missing click stops it');
      },
    );

    await t.test('after a restart the tree is still there, the private window not', async () => {
      assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages before the restart');
      await s.close();
      s = await launchFirefox({ profile, extension });
      const kept = await waitFor(async () =>
        (await s.nodes()).find((n) => n.type === 'tab' && n.url === pages.url(plain)),
      );
      assert.ok(kept, 'the tab is still in the tree');
      // The reading mark kept with "Close and keep" is still there, and opening its window
      // opens that tab.
      if (markKept) {
        const marked = (await s.nodes()).find((n) => n.id === markKept);
        assert.equal(marked?.readingMark, true, 'the reading mark is still there');
        await s.send({ type: 'restore', nodeId: marked.parentId });
        assert.ok(
          await waitFor(async () => (await s.nodes()).find((n) => n.id === markKept)?.chromeTabId, {
            timeout: 15000,
          }),
          'its tab opens next',
        );
      }
      seen = '';
      await s.send({ type: 'ping' });
      assert.ok(await viewSaw(plain), 'and in the tree view');
      assert.deepEqual(placesWith(await everything(), secret), []);
      assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages after the restart');
    });
  },
);
