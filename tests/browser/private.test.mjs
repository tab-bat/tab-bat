/* global chrome -- code run in the extension pages and its worker */
// Flow 2: a private window leaves no trace. Tabs opened, navigated, closed in a
// private window, a step on it undone, the background stopped and woken with it open: their
// addresses and titles are nowhere, not in IndexedDB (tree, backups, lists, page text), not
// in `storage.local` (diagnostic log), not in the storage (here the browser's private file
// system as local folder), not in caches, not in the download folder's backups, and not in
// any file of the profile. The same for a normal window shows that each check would see it.
// Also the paths of taking the open windows into a list and of lists that open privately,
// with a real private window.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  backupOf,
  extensionCopy,
  filesContaining,
  launch,
  pageServer,
  readable,
  removeTempDirs,
  sleep,
  tempDir,
  viewGreeting,
  waitFor,
} from './lib.mjs';

let pages;
let s;
const profile = tempDir('profile');
const secret = `secret${randomBytes(6).toString('hex')}`;
const plain = `normal${randomBytes(6).toString('hex')}`;
/** In the private page's title only, never in an address; and the same for a normal one. */
const secretTitle = `hidden${randomBytes(6).toString('hex')}`;
const plainTitle = `shown${randomBytes(6).toString('hex')}`;
/** Where the browser saves downloads: the backups into the download folder. */
const downloads = tempDir('downloads');
/** A tab of a list that opens privately that cannot open in a private window. */
const odd = `odd${randomBytes(6).toString('hex')}`;

before(async () => {
  pages = await pageServer();
  // Access to all pages and scripting: the page text search may read them without the
  // browser's question; downloads: the backups into the download folder.
  s = await launch({
    profile,
    extension: extensionCopy({ hosts: ['<all_urls>'], permissions: ['scripting', 'downloads'] }),
  });
  await s.cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** Everything the extension stores, as one text per place. */
async function everything() {
  const places = { ...(await s.allIndexedDb()) };
  places['storage.local'] = JSON.stringify(await s.storage());
  Object.assign(
    places,
    await s.run(async () => {
      const out = { 'storage.sync': JSON.stringify(await chrome.storage.sync.get(null)) };
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        out[`cache/${name}`] = (await cache.keys()).map((r) => r.url).join('\n');
      }
      // The browser's private file system: here the local folder for the storage.
      const files = [];
      const walk = async (dir, path) => {
        for await (const [name, handle] of dir.entries()) {
          if (handle.kind === 'directory') await walk(handle, `${path}${name}/`);
          else files.push(`${path}${name}\n${await (await handle.getFile()).text()}`);
        }
      };
      await walk(await navigator.storage.getDirectory(), '');
      out['storage (folder)'] = files.join('\n');
      return out;
    }),
  );
  return Object.fromEntries(Object.entries(places).map(([k, v]) => [k, readable(v)]));
}
const placesWith = (places, text) => Object.keys(places).filter((k) => places[k].includes(text));

test('a private window leaves no trace', { timeout: 180000 }, async (t) => {
  // Page text search on, a backup into the download folder, and a local folder as storage
  // (as in the browser's own file system).
  await s.setStorage({ searchPageText: true, downloadBackup: 'daily' });
  await s.run(async () => {
    const handle = await navigator.storage.getDirectory();
    await new Promise((resolve, reject) => {
      const r = indexedDB.open('tab-bat-sync', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('keys');
      r.onsuccess = () => {
        const tx = r.result.transaction('keys', 'readwrite');
        tx.objectStore('keys').put(handle, 'folder');
        tx.oncomplete = resolve;
        tx.onerror = reject;
      };
    });
    await chrome.storage.local.set({
      sync: {
        enabled: true,
        local: true,
        target: 'local',
        connected: ['local'],
        url: '',
        user: '',
        password: '',
        folder: 'Tab-Bat',
        machineName: 'Test',
        encryption: 'none',
      },
    });
  });

  // A normal window, the same steps: what a leak would look like.
  const normal = await s.run(
    (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
    pages.url(`${plain}-1`),
  );
  const normalPage = await s.pageWhere((url) => url.includes(`${plain}-1`));
  await normalPage.goto(pages.url(`${plain}-2`));
  await s.run(
    (w, url) => chrome.tabs.create({ windowId: w, url, active: false }),
    normal,
    pages.url(`${plain}-3`),
  );

  // The private window: opened, navigated, a second tab, one closed.
  const priv = await s.run(
    (url) => chrome.windows.create({ url, incognito: true, focused: false }).then((w) => w.id),
    pages.url(`${secret}-1`),
  );
  const privPage = await s.pageWhere((url) => url.includes(`${secret}-1`));
  await privPage.goto(pages.url(`${secret}-2`));
  const second = await s.run(
    (w, url) => chrome.tabs.create({ windowId: w, url, active: false }).then((tab) => tab.id),
    priv,
    pages.url(`${secret}-3`),
  );
  // Loaded, and seen by Tab-Bat, before it closes.
  assert.ok(
    await waitFor(async () => {
      const tab = await s.run((id) => chrome.tabs.get(id), second);
      const seen = await s.viewNodes();
      return tab.status === 'complete' && seen.some((n) => n.chromeTabId === second);
    }),
    'the second private tab loaded and in the tree',
  );
  await s.run((id) => chrome.tabs.remove(id), second);

  // A title of its own, which no address holds; the normal window gets one too.
  await privPage.evaluate((title) => (document.title = title), secretTitle);
  await normalPage.evaluate((title) => (document.title = title), plainTitle);
  assert.ok(
    await waitFor(async () => (await s.viewNodes()).some((n) => n.title === secretTitle)),
    'the private title in the tree',
  );

  await t.test('a step on the private window, undone, keeps it private', async () => {
    const third = await s.run(
      (w, url) => chrome.tabs.create({ windowId: w, url, active: false }).then((tab) => tab.id),
      priv,
      pages.url(`${secret}-4`),
    );
    const node = await waitFor(async () =>
      (await s.viewNodes()).find((n) => n.chromeTabId === third),
    );
    assert.ok(node, 'the third private tab in the tree');
    await s.send({ type: 'delete', nodeId: node.id });
    assert.ok(
      await waitFor(async () => !(await s.viewNodes()).some((n) => n.id === node.id)),
      'deleted',
    );
    await s.send({ type: 'undo', area: 'private' });
    const back = await waitFor(async () => (await s.viewNodes()).find((n) => n.id === node.id));
    assert.ok(back, 'back in the tree');
    const tabs = await s.run(() => chrome.tabs.query({}));
    for (const tab of tabs.filter((tab) => (tab.url ?? '').includes(secret))) {
      assert.ok(tab.incognito, `only in a private window: ${tab.id}`);
    }
    assert.ok(!JSON.stringify(await s.nodes()).includes(secret), 'and not stored');
  });

  await t.test('the background stops and wakes with the private window open', async () => {
    await s.closeViews();
    // A fixed wait: the background takes in that the views went before it stops.
    await sleep(300);
    assert.ok(await s.stopWorker(), 'the background is stopped');
    // Woken a moment later: at once, headless Chrome is still tearing the worker down.
    await sleep(500);
    await s.send({ type: 'ping' });
    assert.ok(await waitFor(() => s.workerRunning(), { timeout: 20000 }), 'awake again');
    const nodes = await waitFor(async () => {
      const now = await s.viewNodes();
      return now.some((n) => n.chromeWindowId === priv && n.type === 'window') ? now : undefined;
    });
    assert.ok(nodes, 'the private window is in the tree again');
    assert.ok(
      nodes.some((n) => n.title === secretTitle),
      'with its tabs (the private list from the session)',
    );
    const stored = JSON.stringify(await s.nodes());
    assert.ok(!stored.includes(secret) && !stored.includes(secretTitle), 'and not stored');
  });

  await t.test('"take in open windows" leaves the private window out', async () => {
    const list = { id: crypto.randomUUID(), name: 'New' };
    await s.ask({ type: 'lists-edit', edit: { kind: 'create', ...list, archiveSize: 50 } });
    await s.ask({ type: 'lists-take-open', listId: list.id });
    const nodes = await waitFor(async () => {
      const now = await s.nodes();
      return now.some(
        (n) => n.type === 'window' && n.chromeWindowId === normal && n.listId === list.id,
      )
        ? now
        : undefined;
    });
    assert.ok(nodes, 'the normal window is in the list');
    assert.ok(!JSON.stringify(nodes).includes(secret), 'the private one is not');
  });

  // A backup while the private window is open, also into the download folder (due again).
  await s.setStorage({ downloadBackupLast: null });
  await s.send({ type: 'backup-now' });
  assert.ok(
    await waitFor(async () => (await s.storage('downloadBackupLast')).downloadBackupLast, {
      timeout: 15000,
    }),
    'a backup went into the download folder',
  );

  // Close the private window too, then everything that saves: backup, storage, page text.
  await s.run((id) => chrome.windows.remove(id), priv);
  assert.ok(
    await waitFor(async () => !(await s.viewNodes()).some((n) => n.chromeWindowId === priv)),
    'the private window left the tree',
  );
  await s.send({ type: 'backup-now' });
  await s.ask({ type: 'sync-now' }).catch(() => undefined);
  await s.send({ type: 'sync-now' });
  const places =
    (await waitFor(
      async () => {
        const now = await everything();
        return placesWith(now, plain).length >= 4 ? now : undefined;
      },
      { timeout: 20000, every: 1000 },
    )) ?? (await everything());

  await t.test('the normal address is everywhere (the check sees a leak)', () => {
    const found = placesWith(places, plain);
    t.diagnostic(`normal address in: ${found.join(', ')}`);
    for (const place of [
      'tab-bat/nodes',
      'tab-bat/backups',
      'tab-bat-page-text/pages',
      'storage (folder)',
    ]) {
      assert.ok(found.includes(place), `${place} holds the normal address`);
    }
  });

  await t.test('the private address is nowhere: IndexedDB, storage.local, storage, caches', () => {
    assert.deepEqual(placesWith(places, secret), []);
  });

  await t.test('the private title is nowhere either; the normal one is stored', () => {
    assert.ok(placesWith(places, plainTitle).includes('tab-bat/nodes'), 'the normal title');
    assert.deepEqual(placesWith(places, secretTitle), []);
  });

  await t.test(
    'the backup in the download folder: the normal address, not the private',
    async () => {
      const files = await waitFor(
        async () => {
          const found = filesContaining(downloads, plain);
          return found.length > 0 ? found : undefined;
        },
        { timeout: 15000, every: 500 },
      );
      assert.ok(files, 'a backup in the download folder, with the normal address');
      assert.deepEqual(filesContaining(downloads, secret), []);
      assert.deepEqual(filesContaining(downloads, secretTitle), []);
    },
  );

  await t.test(
    'a list that stops opening privately closes its private windows, saved',
    async () => {
      const id = `stops${randomBytes(6).toString('hex')}`;
      const url = pages.url(id);
      await s.ask({
        type: 'lists-edit',
        edit: { kind: 'create', id, name: 'Stops', archiveSize: 50 },
      });
      await s.ask({ type: 'lists-private', listId: id, private: true });
      await s.ask({ type: 'lists-edit', edit: { kind: 'open-privately', listId: id, on: true } });
      await s.send({
        type: 'import',
        target: 'keep',
        data: {
          ...backupOf([{ id: 's', name: 'Stops window', listId: id, tabs: [{ id: 's1', url }] }]),
          lists: [{ id, name: 'Stops', private: true, openPrivately: true }],
        },
      });
      const stopping = await waitFor(async () =>
        (await s.nodes()).find((n) => n.name === 'Stops window'),
      );
      await s.send({ type: 'restore', nodeId: stopping.id, confirmed: true });
      const node = async () => (await s.nodes()).find((n) => n.id === stopping.id);
      const opened = await waitFor(async () => (await node())?.chromeWindowId);
      assert.ok(opened, 'its window is open');
      const shows = () =>
        s.run(
          (windowId) =>
            chrome.windows.get(windowId, { populate: true }).then(
              (w) => w.incognito && w.tabs.map((x) => x.url),
              () => 'closed',
            ),
          opened,
        );
      assert.ok(await waitFor(async () => (await shows()).includes(url)), 'as a private window');
      await s.ask({ type: 'lists-edit', edit: { kind: 'open-privately', listId: id, on: false } });
      assert.ok(await waitFor(async () => (await shows()) === 'closed'), 'its window closed');
      assert.equal((await node())?.chromeWindowId, null, 'the entry is saved');
      assert.ok(
        (await s.nodes()).some((n) => n.parentId === stopping.id && n.url === url),
        'with its tab',
      );
    },
  );

  await t.test('a private window of a list that opens privately is saved when closed', async () => {
    // As in the settings: a list, made private (a key), set to open privately.
    await s.setStorage({ openWarningTabs: 2 });
    await s.ask({
      type: 'lists-edit',
      edit: { kind: 'create', id: 'vault', name: 'Vault', archiveSize: 50 },
    });
    await s.ask({ type: 'lists-private', listId: 'vault', private: true });
    await s.ask({
      type: 'lists-edit',
      edit: { kind: 'open-privately', listId: 'vault', on: true },
    });
    await s.send({
      type: 'import',
      target: 'keep',
      data: {
        ...backupOf([
          {
            id: 'w',
            name: 'Vault window',
            listId: 'vault',
            tabs: [1, 2, 3].map((i) => ({ id: `t${i}`, url: pages.url(`vault-${i}`) })),
          },
        ]),
        lists: [{ id: 'vault', name: 'Vault', private: true, openPrivately: true }],
      },
    });
    let win = await waitFor(async () => (await s.nodes()).find((n) => n.name === 'Vault window'));
    assert.ok(win, 'imported');
    await s.send({ type: 'restore', nodeId: win.id, confirmed: true });
    const opened = await waitFor(
      async () => (await s.nodes()).find((n) => n.id === win.id)?.chromeWindowId,
    );
    assert.ok(opened, 'opened');
    assert.equal(
      await s.run((id) => chrome.windows.get(id).then((w) => w.incognito), opened),
      true,
      'as a private window',
    );
    await s.run((id) => chrome.windows.remove(id), opened);
    win = await waitFor(
      async () => {
        const node = (await s.nodes()).find((n) => n.id === win.id);
        return node?.chromeWindowId === null ? node : undefined;
      },
      { timeout: 20000 },
    );
    assert.ok(win, 'saved and no longer linked');
    const tabs = (await s.nodes()).filter((n) => n.parentId === win.id);
    assert.equal(tabs.length, 3, 'with its tabs');
    assert.ok(
      tabs.every((n) => n.chromeTabId === null),
      'none counts as open',
    );
  });

  await t.test(
    'a tab of a list that opens privately that cannot open privately stays saved in its list',
    async () => {
      await s.send({
        type: 'import',
        target: 'keep',
        data: {
          ...backupOf([
            {
              id: 'odd-w',
              name: 'Vault odd one',
              listId: 'vault',
              tabs: [
                { id: 'odd-1', url: pages.url('vault-odd') },
                {
                  id: 'odd-2',
                  url: `view-source:${pages.url(odd)}`,
                  title: `title-${odd}`,
                },
              ],
            },
          ]),
          lists: [{ id: 'vault', name: 'Vault', private: true, openPrivately: true }],
        },
      });
      const win = await waitFor(async () =>
        (await s.nodes()).find((n) => n.name === 'Vault odd one'),
      );
      assert.ok(win, 'imported');
      const oddNode = () =>
        s.nodes().then((nodes) => nodes.find((n) => n.parentId === win.id && n.url.includes(odd)));
      assert.ok(await oddNode(), 'with the tab that cannot open privately');
      await s.messages();
      await s.send({ type: 'restore', nodeId: win.id, confirmed: true });
      const opened = await waitFor(
        async () => (await s.nodes()).find((n) => n.id === win.id)?.chromeWindowId,
      );
      assert.ok(opened, 'opened');
      // The sign that opening the window is through: the notice naming the tab that stayed
      // saved, sent after every tab was tried. Only then does "not open anywhere" mean it.
      let seen = '';
      const told = await waitFor(async () => {
        seen += JSON.stringify(await s.messages());
        return seen.includes(`title-${odd}`);
      });
      assert.ok(told, 'told that the tab stayed saved');
      const tabs = await s.run(() =>
        chrome.tabs.query({}).then((all) => all.map((tab) => ({ ...tab, url: tab.url ?? '' }))),
      );
      assert.deepEqual(
        tabs.filter((tab) => JSON.stringify(tab).includes(odd)),
        [],
        'in no window, private or normal',
      );
      const nodes = await s.nodes();
      const node = await oddNode();
      assert.ok(node, 'still saved');
      assert.equal(node.parentId, win.id, 'in its window');
      assert.equal(node.chromeTabId, null, 'not open');
      for (const n of nodes) {
        if (JSON.stringify(n).includes(odd)) {
          assert.ok(n.id === node.id, `only the saved tab holds it (${n.type} ${n.id})`);
        }
      }
      await s.run((id) => chrome.windows.remove(id), opened);
      assert.ok(
        await waitFor(
          async () => (await s.nodes()).find((n) => n.id === win.id)?.chromeWindowId === null,
        ),
        'saved again',
      );
    },
  );

  await t.test(
    '"open privately" above the threshold opens after confirming (in the interface)',
    async () => {
      // The interface in German: the clicks below look for its German labels.
      await s.setStorage({ language: 'de' });
      const tree = await s.browser.newPage();
      tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
      await tree.setViewport({ width: 500, height: 900 });
      await tree.goto(`${s.base}/tree.html`);
      await tree.waitForSelector('.tree .row');
      const clickText = async (selector, text, options) => {
        for (const element of await tree.$$(selector)) {
          if ((await element.evaluate((e) => e.textContent.trim())).startsWith(text)) {
            await element.click(options);
            return true;
          }
        }
        return false;
      };
      const row = await waitFor(async () => {
        for (const element of await tree.$$('.row')) {
          if ((await element.evaluate((e) => e.textContent)).includes('Vault window'))
            return element;
        }
        return undefined;
      });
      assert.ok(row, 'the row of the window');
      await row.click({ button: 'right' });
      assert.ok(
        await waitFor(() => clickText('[role="menuitem"], .menu button', 'Privat öffnen'), {
          timeout: 15000,
        }),
        'menu item "Privat öffnen"',
      );
      const before = await s.run(() =>
        chrome.windows.getAll().then((w) => w.filter((x) => x.incognito).length),
      );
      assert.ok(
        await waitFor(
          () =>
            clickText(
              'dialog button, [role="dialog"] button, [role="alertdialog"] button',
              'Öffnen',
            ),
          { timeout: 15000 },
        ),
        'confirmation with "Öffnen"',
      );
      const opened = await waitFor(async () => {
        const tabs = await s.run(() =>
          chrome.windows
            .getAll({ populate: true })
            .then((w) => w.filter((x) => x.incognito).map((x) => x.tabs.length)),
        );
        return tabs.length > before ? tabs : undefined;
      });
      assert.deepEqual(opened, [3], 'a private window with three tabs');
      await s.run(() =>
        chrome.windows
          .getAll()
          .then((w) =>
            Promise.all(w.filter((x) => x.incognito).map((x) => chrome.windows.remove(x.id))),
          ),
      );
      await tree.close();
      assert.ok(
        await waitFor(async () =>
          (await s.nodes()).some((n) => n.name === 'Vault window' && n.chromeWindowId === null),
        ),
        'saved again',
      );
    },
  );

  await t.test(
    'leaving a private list: the copy with a passphrase comes back with the passphrase alone',
    async (t) => {
      // The language switch before reloaded the page this test sends from.
      await s.closeViews();
      await s.ask({
        type: 'lists-edit',
        edit: { kind: 'create', id: 'diary', name: 'Diary', archiveSize: 50 },
      });
      await s.ask({ type: 'lists-private', listId: 'diary', private: true });
      await s.send({
        type: 'import',
        target: 'keep',
        data: {
          ...backupOf([
            {
              id: 'd',
              name: 'Diary window',
              listId: 'diary',
              tabs: [{ id: 'd1', url: pages.url('diary-1') }],
            },
          ]),
          lists: [{ id: 'diary', name: 'Diary', private: true }],
        },
      });
      assert.ok(
        await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Diary window')),
      );
      const sealed = await s.ask({
        type: 'lists-export-leaving',
        listId: 'diary',
        copy: { mode: 'passphrase', passphrase: 'correct horse' },
      });
      assert.ok(!JSON.stringify(sealed).includes('diary-1'), 'nothing in the clear');
      const plain = await s.ask({
        type: 'lists-export-leaving',
        listId: 'diary',
        copy: { mode: 'plain' },
      });
      assert.ok(JSON.stringify(plain).includes('diary-1'), 'in the clear, as chosen');
      await s.ask({ type: 'lists-leave', listId: 'diary' });
      assert.ok(
        await waitFor(async () => !(await s.nodes()).some((n) => n.name === 'Diary window')),
        'gone here',
      );

      // A wrong passphrase opens nothing; the right one alone brings it back.
      await s.messages();
      await s.send({ type: 'import', target: 'keep', data: sealed, keys: ['wrong'] });
      // The sign that the import is through: its notice (the import tells what it added,
      // or why it failed). Only then does "nothing came in" mean it.
      const noticed = await waitFor(async () =>
        (await s.messages()).find((m) => m.type === 'notice'),
      );
      assert.ok(noticed, 'the import told its result');
      t.diagnostic(`with a wrong passphrase: ${noticed.message}`);
      assert.ok(!(await s.nodes()).some((n) => n.name === 'Diary window'), 'not with a wrong one');
      // First opened, to choose its windows (as the import dialog does), then imported.
      const opened = await s.ask({ type: 'import-unseal', data: sealed, keys: ['correct horse'] });
      assert.equal(opened.locked, 0);
      assert.ok(JSON.stringify(opened.data).includes('diary-1'), 'its windows to choose from');
      const [newId] = Object.keys(opened.listKeys);
      assert.ok(newId, 'a key for the opened list');
      await s.send({
        type: 'import',
        target: 'keep',
        data: opened.data,
        listKeys: opened.listKeys,
      });
      const back = await waitFor(async () =>
        (await s.nodes()).find((n) => n.name === 'Diary window'),
      );
      assert.ok(back, 'back with the passphrase');
      const now = (await s.storage('lists')).lists;
      const list = now.find((l) => l.id === back.listId);
      assert.ok(list?.private, 'as a private list');
      assert.notEqual(list.id, 'diary', 'under a new id');
      assert.equal(
        await s.ask({ type: 'lists-key', listId: list.id }),
        opened.listKeys[list.id],
        'with the key it was opened with',
      );
    },
  );

  await t.test('a private list left closes its open window, with nothing left of it', async () => {
    const id = `vault${randomBytes(6).toString('hex')}`;
    const url = pages.url(id);
    await s.ask({
      type: 'lists-edit',
      edit: { kind: 'create', id, name: 'Left', archiveSize: 50 },
    });
    await s.ask({ type: 'lists-private', listId: id, private: true });
    await s.send({
      type: 'import',
      target: 'keep',
      data: {
        ...backupOf([{ id: 'v', name: 'Left window', listId: id, tabs: [{ id: 'v1', url }] }]),
        lists: [{ id, name: 'Left', private: true }],
      },
    });
    const saved = await waitFor(async () =>
      (await s.nodes()).find((n) => n.name === 'Left window'),
    );
    assert.ok(saved, 'the window is saved in the list');
    await s.send({ type: 'restore', nodeId: saved.id });
    const openTabs = () =>
      s.run(
        (part) =>
          chrome.tabs
            .query({})
            .then(
              (tabs) => tabs.filter((x) => (x.url || x.pendingUrl || '').includes(part)).length,
            ),
        id,
      );
    assert.ok(await waitFor(async () => (await openTabs()) > 0), 'its window is open');
    await s.ask({ type: 'lists-leave', listId: id });
    assert.ok(await waitFor(async () => (await openTabs()) === 0), 'its window closed');
    assert.ok(
      await waitFor(async () => !JSON.stringify(await s.viewNodes()).includes(id)),
      'nothing of it in the tree',
    );
    assert.ok(!JSON.stringify(await s.nodes()).includes(id), 'nor stored');
  });

  await t.test('a private window closes: its undo and redo steps go, the others stay', async () => {
    const steps = async () => {
      const state = (await viewGreeting(s)).findLast((m) => m.type === 'undo-state');
      return [state, state?.private]
        .flatMap((history) => [...(history?.undo ?? []), ...(history?.redo ?? [])])
        .map((step) => step.label);
    };
    const opened = async (name, incognito) => {
      const id = await s.run(
        (url, inPrivate) => chrome.windows.create({ url, incognito: inPrivate }).then((w) => w.id),
        pages.url(name),
        incognito,
      );
      const node = await waitFor(async () =>
        (await s.viewNodes()).find((n) => n.type === 'window' && n.chromeWindowId === id),
      );
      return { id, node };
    };
    const normal = await opened(`${plain}-steps`, false);
    const hidden = await opened(`${secret}-steps`, true);
    await s.send({ type: 'rename', nodeId: normal.node.id, name: `${plain} named` });
    await s.send({ type: 'rename', nodeId: hidden.node.id, name: `${secret} one` });
    await s.send({ type: 'rename', nodeId: hidden.node.id, name: `${secret} two` });
    await s.send({ type: 'undo', area: 'private' });
    assert.equal((await steps()).filter((label) => label.includes(secret)).length, 2);

    await s.run((id) => chrome.windows.remove(id), hidden.id);
    assert.ok(
      await waitFor(async () => !(await s.viewNodes()).some((n) => n.id === hidden.node.id)),
      'gone from the tree',
    );
    const left = await steps();
    assert.deepEqual(
      left.filter((label) => label.includes(secret)),
      [],
    );
    assert.ok(left[0].includes(`${plain} named`), `the normal step is next: ${left[0]}`);
    await s.run((id) => chrome.windows.remove(id), normal.id);
  });

  await t.test(
    'redo of a move of the last tab into a private window leaves no empty one',
    async () => {
      const open = (name, incognito) =>
        s.run(
          (url, inPrivate) =>
            chrome.windows.create({ url, incognito: inPrivate }).then((w) => w.id),
          pages.url(name),
          incognito,
        );
      const nodeOf = (id) =>
        waitFor(async () =>
          (await s.viewNodes()).find((n) => n.type === 'window' && n.chromeWindowId === id),
        );
      const from = await nodeOf(await open(`${plain}-last`, false));
      const into = await nodeOf(await open(`${secret}-into`, true));
      const tab = (await s.viewNodes()).find((n) => n.parentId === from.id);
      const tabIn = (windowId) =>
        waitFor(async () => {
          const now = (await s.viewNodes()).find((n) => n.id === tab.id);
          return now?.parentId === windowId && now.chromeTabId !== null;
        });
      await s.send({
        type: 'move',
        nodeId: tab.id,
        targetId: into.id,
        position: 'inside',
        reopen: true,
        leave: true,
      });
      assert.ok(await tabIn(into.id), 'open in the private window');
      await s.send({ type: 'undo', leave: ['private'] });
      assert.ok(await tabIn(from.id), 'back');
      await s.send({ type: 'redo' });
      assert.ok(await tabIn(into.id), 'there again');
      assert.ok(
        await waitFor(async () => !(await s.viewNodes()).some((n) => n.id === from.id)),
        'no empty window left',
      );
      await s.send({ type: 'undo', leave: ['private'] });
      assert.ok(await tabIn(from.id), 'and back once more');
      const { chromeWindowId } = (await s.viewNodes()).find((n) => n.id === into.id);
      await s.run((id) => chrome.windows.remove(id), chromeWindowId);
      assert.ok(await waitFor(async () => !(await s.viewNodes()).some((n) => n.id === into.id)));
    },
  );

  await t.test(
    'undo of a move into a private window that closed brings back what was below the tab',
    async () => {
      const windowWith = async (names, incognito) => {
        const id = await s.run(
          (url, inPrivate) =>
            chrome.windows.create({ url, incognito: inPrivate }).then((w) => w.id),
          names.map((name) => pages.url(name)),
          incognito,
        );
        return waitFor(async () => {
          const nodes = await s.viewNodes();
          const win = nodes.find((n) => n.type === 'window' && n.chromeWindowId === id);
          // By address: the browser says one opened another, and the tree nests those.
          const tabs = names.map((name) => nodes.find((n) => n.url === pages.url(name)));
          return win && tabs.every(Boolean) ? { win, tabs } : undefined;
        });
      };
      const from = await windowWith([`${plain}-rest`, `${plain}-top`, `${plain}-under`], false);
      const into = await windowWith([`${secret}-holds`], true);
      const [, top, under] = from.tabs;
      await s.send({ type: 'move', nodeId: under.id, targetId: top.id, position: 'inside' });
      await s.send({ type: 'save-close', nodeId: under.id });
      const node = async (id) => (await s.viewNodes()).find((n) => n.id === id);
      assert.ok(
        await waitFor(async () => {
          const now = await node(under.id);
          return now?.parentId === top.id && now.chromeTabId === null;
        }),
        'saved below the tab',
      );
      await s.send({
        type: 'move',
        nodeId: top.id,
        targetId: into.win.id,
        position: 'inside',
        reopen: true,
        leave: true,
      });
      assert.ok(
        await waitFor(async () => (await node(top.id))?.parentId === into.win.id),
        'in the private window',
      );
      const { chromeWindowId } = await node(into.win.id);
      await s.run((id) => chrome.windows.remove(id), chromeWindowId);
      assert.ok(await waitFor(async () => !(await node(under.id))), 'gone with the window');
      await s.send({ type: 'undo' });
      assert.ok(
        await waitFor(
          async () =>
            (await node(top.id))?.parentId === from.win.id &&
            (await node(under.id))?.parentId === top.id,
        ),
        'both back',
      );
      assert.equal((await node(under.id)).url, pages.url(`${plain}-under`));
      const { chromeWindowId: left } = await node(from.win.id);
      await s.run((id) => chrome.windows.remove(id), left);
    },
  );

  await t.test(
    'undo after a private window with nested tabs was deleted stores none of them',
    async () => {
      const page = `${secret}-nested`;
      const id = await s.run(
        (url) => chrome.windows.create({ url, incognito: true }).then((w) => w.id),
        [1, 2, 3].map((n) => pages.url(`${page}-${n}`)),
      );
      const tabs = await waitFor(async () => {
        const nodes = await s.viewNodes();
        const found = [1, 2, 3].map((n) =>
          nodes.find((one) => one.url === pages.url(`${page}-${n}`)),
        );
        return found.every(Boolean) ? found : undefined;
      });
      const node = async (nodeId) => (await s.viewNodes()).find((n) => n.id === nodeId);
      const win = (await s.viewNodes()).find((n) => n.type === 'window' && n.chromeWindowId === id);
      await s.send({ type: 'move', nodeId: tabs[1].id, targetId: tabs[0].id, position: 'inside' });
      await s.send({ type: 'move', nodeId: tabs[2].id, targetId: tabs[1].id, position: 'inside' });
      assert.ok(
        await waitFor(
          async () =>
            (await node(tabs[2].id))?.parentId === tabs[1].id &&
            (await node(tabs[1].id))?.parentId === tabs[0].id,
        ),
        'nested two levels deep',
      );
      // Undo then has a step of its own to take back, whatever the tests before left.
      const normal = await s.run(
        (url) => chrome.windows.create({ url }).then((w) => w.id),
        pages.url(`${plain}-beside`),
      );
      const beside = await waitFor(async () =>
        (await s.viewNodes()).find((n) => n.type === 'window' && n.chromeWindowId === normal),
      );
      await s.send({ type: 'rename', nodeId: beside.id, name: `${plain} beside` });
      await s.send({ type: 'delete', nodeId: win.id });
      assert.ok(await waitFor(async () => !(await node(win.id))), 'deleted');
      await s.send({ type: 'undo', leave: ['private'] });
      assert.ok(await waitFor(async () => (await node(beside.id))?.name !== `${plain} beside`));
      assert.deepEqual(
        (await s.viewNodes()).filter((n) => n.url?.includes(page)),
        [],
        'not in the tree',
      );
      assert.deepEqual(placesWith(await everything(), page), [], 'nor stored anywhere');
      await s.run((windowId) => chrome.windows.remove(windowId), normal);
    },
  );

  await t.test(
    'the last normal window closes with its private list: an empty one is open, the browser stays',
    async () => {
      // Asked from a window that is no normal one, as the Tab-Bat window is: the settings page
      // of the steps before is in a tab, and its window would stay.
      const url = `${s.base}/options.html#last-window`;
      await s.run((u) => chrome.windows.create({ url: u, type: 'popup' }), url);
      const popup = await s.pageWhere((at) => at === url);
      const settingsPage = s.page;

      for (const [how, message] of [
        ['not loaded', (listId) => ({ type: 'lists-status', listId, status: 'unloaded' })],
        ['left', (listId) => ({ type: 'lists-leave', listId })],
      ]) {
        const id = `vault${randomBytes(6).toString('hex')}`;
        s.page = settingsPage.isClosed() ? undefined : settingsPage;
        await s.ask({
          type: 'lists-edit',
          edit: { kind: 'create', id, name: 'Last', archiveSize: 50 },
        });
        await s.ask({ type: 'lists-private', listId: id, private: true });
        const tabs = [{ id: `${id}-1`, url: pages.url(id) }];
        await s.send({
          type: 'import',
          target: 'keep',
          data: {
            ...backupOf([{ id: `${id}-w`, name: id, listId: id, tabs }]),
            lists: [{ id, name: 'Last', private: true }],
          },
        });
        const saved = await waitFor(async () => (await s.nodes()).find((n) => n.name === id));
        assert.ok(saved, `${how}: the window is saved in the list`);
        await s.send({ type: 'restore', nodeId: saved.id });
        const addresses = (w) => w.tabs.map((tab) => tab.pendingUrl || tab.url);
        const normal = async () => (await s.windows()).filter((w) => w.type === 'normal');
        const own = await waitFor(async () =>
          (await normal()).find((w) => addresses(w).some((at) => at.includes(id))),
        );
        assert.ok(own, `${how}: its window is open`);

        s.page = popup;
        await s.run(async (keep) => {
          for (const w of await chrome.windows.getAll()) {
            if (w.type === 'normal' && w.id !== keep) await chrome.windows.remove(w.id);
          }
        }, own.id);
        const alone = async () => {
          const open = await normal();
          return open.length === 1 && open[0].id === own.id;
        };
        assert.ok(await waitFor(alone), `${how}: it is the only normal window`);

        await s.ask(message(id));
        assert.ok(
          await waitFor(async () => !(await normal()).some((w) => w.id === own.id)),
          `${how}: its window closed`,
        );
        const left = await normal();
        assert.equal(left.length, 1, `${how}: one normal window is open`);
        assert.equal(left[0].incognito, false);
        assert.match(addresses(left[0]).join(' '), /^(chrome:\/\/new-?tab[^ ]*|about:blank)$/);
        assert.ok(
          await waitFor(async () => !JSON.stringify(await s.viewNodes()).includes(id)),
          `${how}: nothing of it in the tree`,
        );
      }

      // Without the window asked from, that one is all there is.
      s.page = undefined;
      await popup.close();
      assert.equal(s.browser.connected, true);
      assert.ok((await s.windows()).length > 0, 'the browser is still open');
    },
  );

  await t.test('no file of the profile holds the private address', async () => {
    const last = await everything();
    assert.deepEqual(placesWith(last, secret), [], 'also after closing');
    await s.close();
    s = undefined;
    const control = await waitFor(async () => {
      const files = filesContaining(profile, plain);
      return files.length > 0 ? files : undefined;
    });
    t.diagnostic(`files with the normal address: ${control?.length}`);
    assert.ok(control?.length > 0, 'the normal address is found in the profile');
    assert.deepEqual(filesContaining(profile, secret), []);
    assert.deepEqual(filesContaining(profile, secretTitle), []);
    // The saved tab of the private list is in the extension's own database, and nowhere else
    // (the browser's history, sessions, favicons).
    assert.deepEqual(
      filesContaining(profile, odd).filter((file) => !/IndexedDB/i.test(file)),
      [],
    );
  });
});
