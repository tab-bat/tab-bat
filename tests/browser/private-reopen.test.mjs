/* global chrome, SessionStore -- code run in the extension pages and in Firefox's own window */
// A window of a private list that opens in normal windows, closed and reopened from the
// browser's history (Ctrl+Shift+T): it is back in its list, and its pages are in no other list
// on the way. A saved window of the main list has the same pages and more, so that the new
// window is held back until its tabs have settled. In Chrome and in Firefox (skipped without a
// test Firefox on a developer's machine; on CI that fails).
// covers: src/lib/tree/reopened.ts, src/lib/tree/private-list.ts, src/lib/tree/window-match.ts
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  sleep,
  tempDir,
  waitFor,
} from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

const sessions = [];
let pages;

after(async () => {
  for (const s of sessions) await s.close();
  await pages?.close();
  removeTempDirs();
});

/**
 * The flow; `reopen` does what Ctrl+Shift+T does in that browser, `kept` waits until the
 * browser's history has these pages of the window before it closes.
 */
async function closeAndReopen(s, reopen, kept = async () => undefined) {
  sessions.push(s);
  pages ??= await pageServer();
  await s.ask({
    type: 'lists-edit',
    edit: { kind: 'create', id: 'vault', name: 'Vault', archiveSize: 50 },
  });
  await s.ask({ type: 'lists-private', listId: 'vault', private: true });
  const tabs = (id, names) => names.map((name) => ({ id: `${id}-${name}`, url: pages.url(name) }));
  const own = ['vault-1', 'vault-2', 'vault-3'];
  await s.send({
    type: 'import',
    target: 'keep',
    data: {
      ...backupOf([
        { id: 'n', name: 'Main window', tabs: tabs('n', [...own, 'more-1', 'more-2']) },
        { id: 'v', name: 'Vault window', listId: 'vault', tabs: tabs('v', own) },
        { id: 'o', name: 'Other', tabs: tabs('o', ['other-1']) },
      ]),
      lists: [{ id: 'vault', name: 'Vault', private: true }],
    },
  });
  const byName = (nodes, name) => nodes.find((n) => n.type === 'window' && n.name === name);
  const open = async (name) => {
    const { id } = await waitFor(async () => byName(await s.nodes(), name));
    await s.send({ type: 'restore', nodeId: id, confirmed: true });
    return waitFor(async () => {
      const nodes = await s.nodes();
      const window = byName(nodes, name);
      const here = nodes.filter((n) => n.parentId === window.id);
      return here.every((n) => typeof n.chromeTabId === 'number') && window;
    });
  };
  // The browser needs a window that stays.
  await open('Other');
  const vault = await open('Vault window');
  // The browser's history keeps only pages that came in.
  await waitFor(async () =>
    s.run(
      (windowId) =>
        chrome.tabs.query({ windowId }).then((all) => all.every((t) => t.status === 'complete')),
      vault.chromeWindowId,
    ),
  );
  await kept(own.map((name) => pages.url(name)));
  await s.run((id) => chrome.windows.remove(id).then(() => undefined), vault.chromeWindowId);
  await waitFor(async () => byName(await s.nodes(), 'Vault window').chromeWindowId === null);

  await reopen(s);
  /** The windows, other than the saved one of the main list, that have one of its pages. */
  const holders = (nodes) => {
    const urls = own.map((name) => pages.url(name));
    const parents = nodes.filter((n) => n.type === 'tab' && urls.includes(n.url));
    return [...new Set(parents.map((n) => n.parentId))].filter(
      (id) => id !== byName(nodes, 'Main window').id,
    );
  };
  // Read over and over, as the pages may be in another list only for a moment.
  const back = await waitFor(
    async () => {
      const nodes = await s.nodes();
      assert.deepEqual(holders(nodes), [vault.id], 'its pages are in its own window only');
      const window = byName(nodes, 'Vault window');
      return typeof window.chromeWindowId === 'number' && window;
    },
    { timeout: 20000, every: 50 },
  );
  assert.equal(back.id, vault.id);
  assert.equal(back.listId, 'vault');
  // A moment more, in which nothing may come twice.
  await sleep(2000);
  const nodes = await s.nodes();
  assert.deepEqual(holders(nodes), [vault.id]);
  const entries = nodes.filter((n) => n.parentId === vault.id);
  assert.deepEqual(
    entries.map((n) => [n.url, typeof n.chromeTabId]).sort(),
    own.map((name) => [pages.url(name), 'number']),
    'each page once, open',
  );
  assert.equal(byName(nodes, 'Main window').chromeWindowId, null);
}

test(
  "Chrome: a private list's window reopened is back in its list",
  { timeout: 120000 },
  async () => {
    const s = await launch({
      profile: tempDir('profile'),
      // The test's way to what Ctrl+Shift+T does; Tab-Bat itself does not ask for it.
      extension: extensionCopy({ permissions: ['sessions'] }),
    });
    await closeAndReopen(s, () => s.run(() => chrome.sessions.restore().then(() => undefined)));
  },
);

test(
  "Firefox: a private list's window reopened is back in its list",
  { timeout: 180000, skip: firefoxSkip() },
  async () => {
    requireFirefox();
    const s = await launchFirefox({
      profile: firefoxProfile(),
      extension: firefoxExtensionCopy(),
      // Firefox takes the pages into its history every 15 s, and once more as a window
      // closes: a tab that loaded just before could come back blank (see `kept` below).
      prefs: { 'browser.sessionstore.interval': 200 },
    });
    await closeAndReopen(
      s,
      async () => {
        const [window] = await s.chromeWindows();
        await s.inChrome(window, () => {
          SessionStore.undoCloseWindow(0);
        });
      },
      // Closed before Firefox had all its pages in its history, under load the window came
      // back with one tab blank, and so as a new window of two of the three pages (which by
      // design takes the window of no list).
      async (urls) => {
        const window = await s.chromeWindowWith(urls[0]);
        await waitFor(() =>
          s.inChrome(
            window,
            (want) => {
              const raw = SessionStore.getWindowState(globalThis);
              const [state] = (typeof raw === 'string' ? JSON.parse(raw) : raw).windows;
              const have = state.tabs.map((tab) => tab.entries[tab.index - 1]?.url);
              return want.every((url) => have.includes(url));
            },
            urls,
          ),
        );
      },
    );
  },
);
