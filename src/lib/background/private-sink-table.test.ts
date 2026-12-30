/**
 * The sinks, by table, through the real queue, lists, actions and handlers (see
 * `test-background.ts`): every message a view sends and every browser event the background
 * handles, exercised on the entries of a private window; then every kind of private list,
 * through the paths that took entries out of such lists before. After each: `expectNoSink`.
 *
 * The first two tables are typed over all messages and events: a new one does not compile
 * until it has a row, saying how it is exercised on a private entry, or why not (`noNode`).
 * Vitest does not check types: a test compares the rows of each with what the background
 * really has (its events, and the messages its handlers take). A third table takes the
 * keyboard shortcuts and the tab menu. Not in them, after a look at each: the settings page's
 * requests (the lists requests that move or delete entries are in the private-list table, the
 * export is a sink checked by `expectNoSink`, the rest carry settings, files the user chose,
 * or device and list metadata), the developer menu's requests (its counts leave the private
 * windows out, its diagnostic log is the help's, its test list is a normal list of its own;
 * `dev-menu.test.ts`), the alarms (they start a sync round, which runs inside every
 * row's check) and the address bar (its hits leave out private lists; Enter opens through
 * rows that are there).
 */
import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createBackup } from '../backup';
import { readOpenPages } from '../page-text';
import type { FromViewMessage } from '../messages';
import { lockedListsSetting } from '../settings';
import { generateKey, openText } from '../sync/format';
import { keyStore } from '../sync/keystore';
import { listOf, type ListInfo } from '../tree/lists';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TabNode,
  type TreeNode,
} from '../tree/types';
import type { createBrowserEvents } from './browser-events';
import type { ListPlace } from './list-sync';
import { windowLinks } from './log-context';
import {
  backupBeforeUpdate,
  backupUpgradeCopies,
  beforeUpdate,
  upgradeCopiesOf,
} from './update-backup';
import {
  countedPlace,
  expectNoSink as expectNoneIn,
  type CountedStore,
  persisted,
  testBackground,
  type PrivateIds,
  type TestBackground,
} from './test-background';
import { serverPlace, webdavPlace, type NetworkPlace } from './test-places';
import { cleanItems } from '../tree/markdown';
import { listId } from '../tree/test-tree';

const MAIN: ListInfo = { id: MAIN_LIST, name: 'Main', archiveSize: 50 };
/** The private window's browser ids, and those of what the rows add to it. */
const PRIVATE_WINDOW = 9902;
const OTHER_PRIVATE_WINDOW = 9903;
const TAB_ONE = 99020;
const TAB_TWO = 99021;
const TAB_NEW = 99022;
const TAB_REPLACING = 99023;
const NORMAL_WINDOW = 1;
const NORMAL_TAB = 10;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fakeBrowser.reset();
});

/**
 * The browser as opening, closing, grouping and reading use it, on the background's model.
 * Closing a window or tab sends the browser's events, as the browser does.
 */
function fakeChrome(t: TestBackground): void {
  const model = t.browserModel;
  let nextWindowId = 50;
  let nextTabId = 500;
  const own = browser.runtime.getURL('/');
  const windowOfTab = (tabId: number) =>
    [...model.windows.values()].find((window) => window.tabs.some((tab) => tab.id === tabId));
  const asWindow = (id: number) => {
    const window = model.windows.get(id)!;
    return {
      id,
      incognito: Boolean(window.incognito),
      type: 'normal',
      state: 'normal',
      focused: false,
      alwaysOnTop: false,
      tabs: window.tabs.map((tab) => model.tab(tab.id)!),
    };
  };
  const stub = (target: object, name: string, implementation: (...args: never[]) => unknown) => {
    const methods = target as Record<string, (...args: unknown[]) => unknown>;
    if (typeof methods[name] === 'function') {
      vi.spyOn(methods, name).mockImplementation(implementation as never);
    }
  };
  // The typings pick the callback form of `getInfo`; the code awaits the promise form.
  stub(browser.system.display, 'getInfo', () => Promise.resolve([]));
  stub(browser.runtime, 'getPlatformInfo', () => Promise.resolve({ os: 'linux' }));
  stub(browser.windows, 'create', (data?: Browser.windows.CreateData) => {
    const id = nextWindowId++;
    const incognito = Boolean(data?.incognito);
    model.open(id, incognito);
    const urls = data?.url === undefined ? ['chrome://newtab/'] : [data.url].flat();
    for (const url of urls) model.addTab(id, nextTabId++, url);
    t.events.windowCreated({ id, incognito });
    return Promise.resolve(asWindow(id));
  });
  stub(browser.windows, 'get', (id: number) =>
    model.windows.has(id) ? Promise.resolve(asWindow(id)) : Promise.reject(new Error('No window')),
  );
  stub(browser.windows, 'getAll', () =>
    Promise.resolve([...model.windows.keys()].map((id) => asWindow(id))),
  );
  stub(browser.windows, 'update', (id: number) =>
    model.windows.has(id) ? Promise.resolve(asWindow(id)) : Promise.reject(new Error('No window')),
  );
  stub(browser.windows, 'remove', (id: number) => {
    const window = model.windows.get(id);
    if (!window) return Promise.reject(new Error('No window'));
    model.windows.delete(id);
    for (const tab of window.tabs) {
      t.events.tabRemoved(tab.id, { windowId: id, isWindowClosing: true });
    }
    t.events.windowRemoved(id);
    return Promise.resolve();
  });
  stub(browser.tabs, 'create', (props: Browser.tabs.CreateProperties) => {
    const url = props.url ?? 'chrome://newtab/';
    const normal = [...model.windows.values()].find((window) => !window.incognito)?.id;
    let windowId = props.windowId ?? normal ?? NORMAL_WINDOW;
    // Chrome cannot show an extension's pages in a private window: a normal one gets them.
    if (url.startsWith(own) && model.windows.get(windowId)?.incognito && normal !== undefined) {
      windowId = normal;
    }
    if (!model.windows.has(windowId)) return Promise.reject(new Error('No window'));
    return Promise.resolve(model.addTab(windowId, nextTabId++, url));
  });
  stub(browser.tabs, 'remove', (ids: number | number[]) => {
    for (const id of [ids].flat()) {
      const window = windowOfTab(id);
      if (!window) continue;
      model.removeTab(id);
      t.events.tabRemoved(id, { windowId: window.id, isWindowClosing: false });
    }
    return Promise.resolve();
  });
  stub(browser.tabs, 'get', (id: number) => {
    const tab = model.tab(id);
    return tab ? Promise.resolve(tab) : Promise.reject(new Error('No tab'));
  });
  stub(browser.tabs, 'update', (id: number) => {
    const tab = model.tab(id);
    return tab ? Promise.resolve(tab) : Promise.reject(new Error('No tab'));
  });
  stub(browser.tabs, 'query', (query: { windowId?: number; active?: boolean }) =>
    Promise.resolve(
      [...model.windows.values()]
        .filter((window) => query.windowId === undefined || window.id === query.windowId)
        .flatMap((window) => window.tabs.map((tab) => model.tab(tab.id)!))
        .filter((tab) => query.active === undefined || tab.active === query.active),
    ),
  );
  stub(browser.tabs, 'discard', (id: number) => {
    const tab = model.tab(id);
    return tab ? Promise.resolve(tab) : Promise.reject(new Error('No tab'));
  });
  stub(browser.tabs, 'move', () => Promise.resolve([]));
  stub(browser.tabs, 'group', () => Promise.resolve(7));
  stub(browser.tabs, 'ungroup', () => Promise.resolve());
  if (browser.tabGroups) {
    stub(browser.tabGroups, 'query', () => Promise.resolve([]));
    stub(browser.tabGroups, 'update', () => Promise.resolve({}));
  }
}

let worlds = 0;

/** A secret that no other test has, for addresses; titles get another one (`titleSecret`). */
function newSecret(): string {
  return `secret${++worlds}x`;
}

/**
 * The secret in the titles of the entries whose addresses hold `secret`. Another one, as
 * notices may name titles (decision 0002).
 */
const titleSecret = (secret: string) => secret.replace('secret', 'hushed');

/** The title of a page at an address: with the titles' secret where the address has one. */
function titleFor(url: string, title: string): string {
  const secret = /secret\d+x/.exec(url)?.[0];
  return secret ? `${title} ${titleSecret(secret)}` : title;
}

/** Every sink, for the secret in addresses and the one in titles. */
const expectNoSink: typeof expectNoneIn = (t, secret, options = {}) =>
  expectNoneIn(t, secret, { title: titleSecret(secret), ...options });

/** The storage location the next background syncs with: a folder, unless a block says so. */
let newPlace: () => ListPlace = countedPlace;

/** A background with a storage location, as the tracker starts it; errors to the console. */
async function background(lists: ListInfo[], defaultList: ListId = MAIN_LIST) {
  const kept = persisted('sink', lists);
  kept.defaultList = defaultList;
  const place = newPlace();
  const t = await testBackground({
    persisted: kept,
    place,
    // As the tracker: a failed task goes to the console (which `expectNoSink` reads).
    onError: (error) => console.error('Tab-Bat:', error),
  });
  fakeChrome(t);
  (place as Partial<NetworkPlace>).connect?.();
  return t;
}

/** A saved window with one tab, straight into the tree and saved. */
async function savedWindow(t: TestBackground, id: NodeId, listId: ListId, url: string) {
  await t.commit.inQueue((tree) => {
    tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId }, ROOT_ID);
    tree.insert(
      {
        id: `${id}-tab`,
        type: 'tab',
        chromeTabId: null,
        url,
        title: titleFor(url, 'A saved page'),
        pinned: false,
        active: false,
      },
      id,
    );
  });
  await t.settle();
}

/** A window opened in the browser, with tabs on the secret's pages, as its events bring it. */
async function openWindow(
  t: TestBackground,
  windowId: number,
  incognito: boolean,
  tabs: [number, string][],
): Promise<NodeId> {
  t.browserModel.open(windowId, incognito);
  t.events.windowCreated({ id: windowId, incognito });
  for (const [tabId, url] of tabs) {
    const tab = t.browserModel.addTab(windowId, tabId, url, {
      title: titleFor(url, `Page ${tabId}`),
      favIconUrl: `${new URL(url).origin}/icon.png`,
    });
    t.events.tabCreated(tab);
    t.events.tabUpdated(tabId, { status: 'complete' }, tab);
  }
  await t.settle();
  return t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((node) => node.type === 'window' && node.chromeWindowId === windowId)!.id;
}

/** Closes a browser window as the user does: its events, then what they queued. */
async function closeWindow(t: TestBackground, windowId: number): Promise<void> {
  const window = t.browserModel.windows.get(windowId);
  if (!window) return;
  t.browserModel.windows.delete(windowId);
  for (const tab of window.tabs) {
    t.events.tabRemoved(tab.id, { windowId, isWindowClosing: true });
  }
  t.events.windowRemoved(windowId);
  await t.settle();
  // Past the grace a closing window gets.
  t.commit.enqueue(() => void t.state.sync.finishPendingClosings(0));
  await t.settle();
}

interface PrivateWorld {
  t: TestBackground;
  secret: string;
  /** The private window's entry, its two open tabs, and a saved tab in it. */
  window: NodeId;
  one: NodeId;
  two: NodeId;
  saved: NodeId;
  normalWindow: NodeId;
  normalTab: NodeId;
  ids: PrivateIds;
}

/**
 * A normal window, and a private window with two open tabs and one saved, on the secret's
 * pages (with icons from there). The private ids are those of its entries and of every
 * private browser window and tab the rows open.
 */
async function privateWorld(): Promise<PrivateWorld> {
  const secret = newSecret();
  const t = await background([MAIN]);
  const normalWindow = await openWindow(t, NORMAL_WINDOW, false, [
    [NORMAL_TAB, 'https://example.com/normal'],
  ]);
  t.events.focusChanged(NORMAL_WINDOW);
  const window = await openWindow(t, PRIVATE_WINDOW, true, [
    [TAB_ONE, `https://${secret}.example/one`],
    [TAB_TWO, `https://${secret}.example/two`],
  ]);
  t.events.tabActivated({ tabId: TAB_ONE, windowId: PRIVATE_WINDOW });
  const saved = `saved-${secret}`;
  await t.commit.inQueue((tree) => {
    tree.insert(
      {
        id: saved,
        type: 'tab',
        chromeTabId: null,
        url: `https://${secret}.example/saved`,
        title: `Saved in the private window ${titleSecret(secret)}`,
        pinned: false,
        active: false,
      },
      window,
    );
  });
  await t.settle();
  const one = t.state.sync.nodeOfTab(TAB_ONE)!.id;
  const two = t.state.sync.nodeOfTab(TAB_TWO)!.id;
  expect([one, two, saved].map((id) => listOf(t.state.sync.tree.map, id))).toEqual([
    PRIVATE_LIST,
    PRIVATE_LIST,
    PRIVATE_LIST,
  ]);
  return {
    t,
    secret,
    window,
    one,
    two,
    saved,
    normalWindow,
    normalTab: t.state.sync.nodeOfTab(NORMAL_TAB)!.id,
    ids: {
      nodes: [window, one, two, saved],
      numbers: [PRIVATE_WINDOW, OTHER_PRIVATE_WINDOW, TAB_ONE, TAB_TWO, TAB_NEW, TAB_REPLACING],
    },
  };
}

/** How a row exercises its message or event on the private window's entries, or why not. */
type Row = ((w: PrivateWorld) => Promise<void>) | { noNode: string };

/** The test for one table: each row on a fresh private window, then every sink. */
function rowTests<K extends string>(rows: Record<K, Row>): void {
  for (const [name, row] of Object.entries(rows) as [K, Row][]) {
    // The reason is in the table.
    if (typeof row !== 'function') continue;
    it(name, async () => {
      const w = await privateWorld();
      await row(w);
      await w.t.settle();
      await expectNoSink(w.t, w.secret, { ids: w.ids });
    });
  }
}

const send = (w: PrivateWorld, message: FromViewMessage) => w.t.fromView(message);

/** Deletes the first private tab, as a step to undo. */
const deleteOne = (w: PrivateWorld) => send(w, { type: 'delete', nodeId: w.one });

const messages: Record<FromViewMessage['type'], Row> = {
  ping: { noNode: 'answered on arrival, before the queue; it names nothing' },
  'panel-window': { noNode: 'answered on arrival, before the queue; it names no entry' },
  activate: (w) => send(w, { type: 'activate', nodeId: w.one }),
  'save-close': (w) => send(w, { type: 'save-close', nodeId: w.one }),
  // Worked tab by tab, with a saved tab to open next: once beside the current one, once asked to
  // close and keep it, which a private window does not do.
  'step-on': async (w) => {
    await send(w, { type: 'set-next-on-close', nodeId: w.window, mode: 'order' });
    await send(w, { type: 'step-on', nodeId: w.one, close: false, next: w.saved });
    await send(w, { type: 'step-on', nodeId: w.one, close: true });
  },
  'save-close-others': (w) => send(w, { type: 'save-close-others', nodeIds: [w.one] }),
  'save-close-all': (w) => send(w, { type: 'save-close-all' }),
  'save-close-quit': (w) => send(w, { type: 'save-close-quit' }),
  'open-all-tabs': (w) => send(w, { type: 'open-all-tabs', nodeId: w.window }),
  restore: (w) => send(w, { type: 'restore', nodeId: w.saved }),
  delete: deleteOne,
  rename: (w) => send(w, { type: 'rename', nodeId: w.window, name: `Named ${w.secret}` }),
  insert: (w) =>
    send(w, {
      type: 'insert',
      node: { id: `note-${w.secret}`, type: 'note', text: `A note on ${w.secret}` },
      parentId: w.window,
    }),
  'set-color': async (w) => {
    await send(w, {
      type: 'insert',
      node: { id: `section-${w.secret}`, type: 'separator', text: `About ${w.secret}` },
      parentId: w.window,
    });
    await send(w, { type: 'set-color', nodeId: `section-${w.secret}`, color: 'blue' });
  },
  'group-tabs': (w) =>
    send(w, { type: 'group-tabs', nodeIds: [w.one, w.two], groupId: `group-${w.secret}` }),
  // A saved normal window shares a page with the private window: linking must not take the
  // private window for it.
  'link-open-windows': async (w) => {
    const shared = 'https://example.com/shared';
    const tab = w.t.browserModel.addTab(PRIVATE_WINDOW, TAB_NEW, shared, { title: 'Shared' });
    w.t.events.tabCreated(tab);
    await savedWindow(w.t, 'saved-normal', MAIN_LIST, shared);
    await send(w, { type: 'link-open-windows' });
  },
  'reveal-active': (w) => send(w, { type: 'reveal-active' }),
  'private-close': (w) => send(w, { type: 'private-close', windowId: PRIVATE_WINDOW }),
  'private-adopt': {
    noNode:
      "keeping a private window's tabs is the explicit wish decision 0002 names: it stores them; what it must not take is in the list kinds table",
  },
  'open-private': (w) => send(w, { type: 'open-private', nodeIds: [w.window] }),
  'private-update': {
    noNode:
      'updating the saved window a private one was opened from is the answer to the question naming it (explicit); when it is asked is in the list kinds table',
  },
  'sync-now': { noNode: 'starts the sync engine; every check runs a round itself' },
  'remote-copy': {
    noNode: 'copies from another device or a read-only list: in the list kinds table',
  },
  'remote-open': {
    noNode: 'opens from another device or a read-only list: in the list kinds table',
  },
  'set-locked': (w) => send(w, { type: 'set-locked', nodeIds: [w.window], locked: true }),
  'keep-from-archive': (w) => send(w, { type: 'keep-from-archive', nodeIds: [w.window] }),
  // The private windows cannot carry it: nothing changes.
  'set-keep-in-list': (w) => send(w, { type: 'set-keep-in-list', nodeIds: [w.window], on: true }),
  'move-to-archive': (w) => send(w, { type: 'move-to-archive', nodeIds: [w.window] }),
  'take-from-archive': (w) => send(w, { type: 'take-from-archive', nodeIds: [w.window] }),
  'set-next-on-close': (w) =>
    send(w, { type: 'set-next-on-close', nodeId: w.window, mode: 'order' }),
  // The private windows cannot carry the mark: nothing changes.
  'set-open-at-start': (w) => send(w, { type: 'set-open-at-start', nodeIds: [w.window], on: true }),
  'set-start-tab': async (w) => {
    // The mark counts where tabs open one by one: there it is set, in memory only.
    await send(w, { type: 'set-next-on-close', nodeId: w.window, mode: 'order' });
    await send(w, { type: 'set-start-tab', nodeIds: [w.saved, w.one], on: true });
  },
  'open-random-tab': (w) => send(w, { type: 'open-random-tab', nodeId: w.window }),
  queue: async (w) => {
    // Tab by tab at random (so that the saved tab is not next anyway), then the saved tab into
    // the queue, with a place and out of it: in memory only.
    await send(w, { type: 'set-next-on-close', nodeId: w.window, mode: 'random' });
    await send(w, { type: 'queue', nodeIds: [w.saved], move: 'next' });
    await send(w, { type: 'queue', nodeIds: [w.saved], move: 2 });
  },
  'clear-queue': async (w) => {
    await send(w, { type: 'set-next-on-close', nodeId: w.window, mode: 'order' });
    await send(w, { type: 'queue', nodeIds: [w.saved], move: 'end' });
    await send(w, { type: 'clear-queue', nodeId: w.window });
  },
  split: (w) => send(w, { type: 'split', nodeIds: [w.one, w.two] }),
  unsplit: (w) => send(w, { type: 'unsplit', nodeId: w.one }),
  // Refused for tabs of a private window; nothing is running to stop.
  'get-titles': async (w) => {
    await send(w, { type: 'get-titles', nodeIds: [w.saved] });
    await send(w, { type: 'get-titles', nodeIds: [w.window], missing: true });
  },
  'stop-titles': (w) => send(w, { type: 'stop-titles' }),
  'set-muted': (w) => send(w, { type: 'set-muted', nodeId: w.one, muted: true }),
  unload: async (w) => {
    await send(w, { type: 'unload', nodeIds: [w.one] });
    await send(w, { type: 'unload', nodeIds: [w.one], others: true });
  },
  'set-pinned': async (w) => {
    await send(w, { type: 'set-pinned', nodeId: w.saved, pinned: true });
    await send(w, { type: 'set-pinned', nodeId: w.one, pinned: true });
  },
  'set-favorite': (w) => send(w, { type: 'set-favorite', nodeIds: [w.window], favorite: true }),
  'show-in-tree': async (w) => {
    await send(w, { type: 'show-in-tree', nodeId: w.one });
    await send(w, { type: 'show-in-tree', nodeId: w.window, tabId: TAB_ONE });
  },
  'show-in-panel': (w) => send(w, { type: 'show-in-panel', windowId: 1, tabId: TAB_ONE }),
  'get-diagnostics': (w) => send(w, { type: 'get-diagnostics' }),
  'set-collapsed': (w) => send(w, { type: 'set-collapsed', nodeId: w.window, collapsed: true }),
  'keep-tabs': (w) => send(w, { type: 'keep-tabs', nodeIds: [w.one] }),
  // The private windows are never cleaned up, also when a view names their entries.
  'remove-duplicates': (w) =>
    send(w, {
      type: 'remove-duplicates',
      withQuery: false,
      within: { windowIds: [w.window, w.normalWindow], others: true },
      keep: [[`${PRIVATE_LIST}|https://${w.secret}.example/one`, w.one]],
      remove: [w.one, w.two, w.saved],
    }),
  'collapse-all': (w) => send(w, { type: 'collapse-all', scope: 'windows', collapsed: true }),
  // The private windows are not sorted; sorting the list beside them takes nothing of theirs.
  'sort-windows': async (w) => {
    await send(w, { type: 'sort-windows', listId: PRIVATE_LIST, by: 'name' });
    await send(w, { type: 'sort-windows', listId: PRIVATE_LIST, by: 'kept', favoritesFirst: true });
    await send(w, { type: 'sort-windows', listId: MAIN_LIST, by: 'used' });
  },
  import: {
    noNode:
      'adds entries from a file, not from a private window; private lists in files are in the list kinds table',
  },
  'clear-all': (w) => send(w, { type: 'clear-all' }),
  'new-tab': (w) => send(w, { type: 'new-tab', windowNodeId: w.window }),
  'new-tab-below': (w) => send(w, { type: 'new-tab-below', nodeId: w.one }),
  'new-window-after': (w) => send(w, { type: 'new-window-after', afterId: w.window }),
  paste: (w) =>
    send(w, {
      type: 'paste',
      items: [
        { kind: 'tab', text: 'Pasted', url: `https://${w.secret}.example/pasted`, children: [] },
      ],
      rowId: w.one,
      position: 'after',
      open: true,
    }),
  'link-ask': async (w) => {
    const token = await linkWaiting(w);
    await send(w, { type: 'link-ask', token });
  },
  // Without the user's yes: asked about, not added; into the private window it goes.
  'link-add': async (w) => {
    const token = await linkWaiting(w);
    await send(w, { type: 'link-add', token, targetId: w.normalWindow });
    expect(w.t.views.at(-1)).toMatchObject({
      type: 'link',
      link: { ask: { targetId: w.normalWindow } },
    });
    await send(w, { type: 'link-add', token, targetId: w.window });
    expect(w.t.views).toContainEqual({ type: 'link', token, added: true });
  },
  'link-cancel': async (w) => {
    const token = await linkWaiting(w);
    await send(w, { type: 'link-cancel', token });
  },
  'backup-now': (w) => send(w, { type: 'backup-now' }),
  'list-backups': (w) => send(w, { type: 'list-backups' }),
  'restore-backup': async (w) => {
    await send(w, { type: 'backup-now' });
    const latest = (await w.t.store.listBackups()).at(-1)!;
    await send(w, { type: 'restore-backup', id: latest.id });
  },
  undo: async (w) => {
    await deleteOne(w);
    await send(w, { type: 'undo', area: 'private' });
  },
  redo: async (w) => {
    await deleteOne(w);
    await send(w, { type: 'undo', area: 'private' });
    await send(w, { type: 'redo', area: 'private' });
  },
  'clear-history': async (w) => {
    await deleteOne(w);
    await send(w, { type: 'clear-history', area: 'private' });
  },
  batch: (w) =>
    send(w, {
      type: 'batch',
      label: 'Several',
      messages: [
        { type: 'set-locked', nodeIds: [w.window], locked: true },
        { type: 'delete', nodeId: w.two },
      ],
      backupFirst: true,
    }),
  'new-window': (w) => send(w, { type: 'new-window', nodeIds: [w.one] }),
  // Without `reopen`: the confirmed move (decision 0002) is the user's explicit wish.
  move: (w) => send(w, { type: 'move', nodeId: w.one, targetId: w.normalTab, position: 'after' }),
  // Without `reopen`: out of the private windows only with the user's yes (decision 0002);
  // nothing of it may reach the targets used last either.
  'move-to-target': (w) =>
    send(w, { type: 'move-to-target', nodeIds: [w.one], targetId: w.normalWindow }),
  // The popup on a private tab, without the yes: moving it and a copy of its page are asked
  // about in the popup; nothing of it may reach the targets used last either.
  'tab-to-target': async (w) => {
    for (const copy of [false, true]) {
      const token = `popup-${copy}`;
      const targetId = w.normalWindow;
      await send(w, { type: 'tab-to-target', token, tabId: TAB_ONE, targetId, copy });
      expect(w.t.views.at(-1)).toMatchObject({ type: 'link', token, link: { ask: { targetId } } });
      await send(w, { type: 'link-add', token, targetId });
      expect(w.t.views.at(-1)).toMatchObject({ type: 'link', token, link: { ask: { targetId } } });
    }
  },
  // The same page twice in the private window, then only the older one: open, then saved.
  'keep-older': async (w) => {
    const one = w.t.state.sync.tree.get(w.one)!;
    const items = [
      { kind: 'tab', url: one.type === 'tab' ? one.url : '', text: 'Again', children: [] },
    ];
    const before = new Set(w.t.state.sync.tree.map.keys());
    await send(w, { type: 'paste', items: cleanItems(items), rowId: w.two });
    const added = [...w.t.state.sync.tree.map.keys()].find((id) => !before.has(id))!;
    const said = w.t.views.find((m) => m.type === 'notice' && m.twice);
    expect(said).toMatchObject({ twice: { pairs: [{ added, older: w.one }] } });
    await send(w, { type: 'keep-older', pairs: [{ added, older: w.one }], key: 'none' });
    expect(w.t.state.sync.tree.get(added)).toBeUndefined();
  },
  'new-window-in-list': (w) => send(w, { type: 'new-window-in-list', listId: PRIVATE_LIST }),
  // Without `reopen` or `copy`: both are the user's explicit wish (decision 0002).
  'move-to-list': (w) => send(w, { type: 'move-to-list', nodeIds: [w.window], listId: MAIN_LIST }),
  // Within the private window; a copy elsewhere is the user's explicit wish.
  copy: (w) => send(w, { type: 'copy', nodeId: w.one, targetId: w.two, position: 'after' }),
};

type BrowserEvents = ReturnType<typeof createBrowserEvents>;

const events: Record<keyof BrowserEvents, Row> = {
  tabCreated: async (w) => {
    const tab = w.t.browserModel.addTab(PRIVATE_WINDOW, TAB_NEW, `https://${w.secret}.example/new`);
    w.t.events.tabCreated({ ...tab, openerTabId: TAB_ONE });
  },
  tabUpdated: async (w) => {
    const tab = w.t.browserModel.windows.get(PRIVATE_WINDOW)!.tabs[0]!;
    tab.url = `https://${w.secret}.example/elsewhere`;
    const changed = w.t.browserModel.tab(TAB_ONE)!;
    w.t.events.tabUpdated(TAB_ONE, { status: 'loading', url: tab.url }, changed);
    w.t.events.tabUpdated(TAB_ONE, { status: 'complete', pinned: true }, changed);
  },
  tabRemoved: async (w) => {
    w.t.browserModel.removeTab(TAB_TWO);
    w.t.events.tabRemoved(TAB_TWO, { windowId: PRIVATE_WINDOW, isWindowClosing: false });
  },
  tabMoved: async (w) => {
    w.t.browserModel.windows.get(PRIVATE_WINDOW)!.tabs.reverse();
    w.t.events.tabMoved(TAB_TWO, { windowId: PRIVATE_WINDOW, fromIndex: 1, toIndex: 0 });
  },
  tabAttached: async (w) => {
    await openWindow(w.t, OTHER_PRIVATE_WINDOW, true, [
      [TAB_NEW, `https://${w.secret}.example/other`],
    ]);
    const [moved] = w.t.browserModel.windows.get(PRIVATE_WINDOW)!.tabs.splice(1, 1);
    w.t.browserModel.windows.get(OTHER_PRIVATE_WINDOW)!.tabs.push({
      ...moved!,
      windowId: OTHER_PRIVATE_WINDOW,
    });
    w.t.events.tabAttached(TAB_TWO, { newWindowId: OTHER_PRIVATE_WINDOW, newPosition: 1 });
  },
  tabActivated: async (w) => w.t.events.tabActivated({ tabId: TAB_TWO, windowId: PRIVATE_WINDOW }),
  focusChanged: async (w) => {
    w.t.events.focusChanged(PRIVATE_WINDOW);
    w.t.events.focusChanged(NORMAL_WINDOW);
  },
  tabReplaced: async (w) => {
    const tabs = w.t.browserModel.windows.get(PRIVATE_WINDOW)!.tabs;
    tabs[1] = { ...tabs[1]!, id: TAB_REPLACING, url: `https://${w.secret}.example/replacing` };
    w.t.events.tabReplaced(TAB_REPLACING, TAB_TWO);
  },
  treeWindowKnown: async (w) => w.t.events.treeWindowKnown(PRIVATE_WINDOW),
  boundsChanged: async (w) => w.t.events.boundsChanged({ id: PRIVATE_WINDOW }),
  groupChanged: async (w) => {
    for (const kind of ['group-created', 'group-updated', 'group-moved', 'group-removed']) {
      w.t.events.groupChanged(kind)({ id: 7, windowId: PRIVATE_WINDOW });
    }
  },
  windowCreated: async (w) => {
    await openWindow(w.t, OTHER_PRIVATE_WINDOW, true, [
      [TAB_NEW, `https://${w.secret}.example/another`],
    ]);
  },
  // Never for a private window (they are not held back): if it were, nothing leaves either.
  windowDecided: async (w) => {
    w.t.events.tabActivated({ tabId: TAB_TWO, windowId: PRIVATE_WINDOW });
    w.t.events.windowDecided(PRIVATE_WINDOW);
  },
  windowRemoved: async (w) => {
    // The setting that asks: the question goes to the tree window, nowhere else.
    w.t.state.privateClose = 'ask';
    await closeWindow(w.t, PRIVATE_WINDOW);
    expect(w.t.views.filter((view) => view.type === 'private-closed')).toHaveLength(1);
  },
};

/** The private window in front, as the browser says after a key press in it. */
function privateInFront(w: PrivateWorld): void {
  w.t.events.focusChanged(PRIVATE_WINDOW);
  const model = w.t.browserModel;
  vi.spyOn(browser.windows, 'getLastFocused').mockResolvedValue({
    id: PRIVATE_WINDOW,
    incognito: true,
    tabs: model.windows.get(PRIVATE_WINDOW)!.tabs.map((tab) => model.tab(tab.id)!),
  } as never);
}

/**
 * The keyboard shortcuts and the tab menu, by the actions they call (in the queue, where the
 * tracker puts them; the tracker's own dispatch is not in the test background). Those that
 * do what a view's message does are rows there: closing or keeping the private windows
 * (`private-close`, `private-adopt`), closing everything (`save-close-all`,
 * `save-close-quit`).
 */
const shortcuts: Record<string, Row> = {
  'save and close the current window': async (w) => {
    privateInFront(w);
    w.t.commit.enqueue(() => w.t.actions.saveCloseCurrent('window'));
  },
  'save and close the current tab': async (w) => {
    privateInFront(w);
    w.t.commit.enqueue(() => w.t.actions.saveCloseCurrent('tab'));
  },
  'close the other tabs of the current window and keep them': async (w) => {
    privateInFront(w);
    w.t.commit.enqueue(() => w.t.actions.saveCloseOthersCurrent());
  },
  'a new tab at the end of the current window': async (w) => {
    privateInFront(w);
    await w.t.actions.newTabAtEnd();
  },
  'a new tab below the current one': async (w) => {
    privateInFront(w);
    await w.t.actions.newTabBelowCurrent();
  },
  // Firefox's menu of the tab strip.
  'the tab menu: a new tab below this one': (w) => w.t.actions.openTabBelow(TAB_ONE),
  // The browser's menu on a link of a private page: to a normal window only after a yes.
  'the link menu: a private link to a normal window': async (w) => {
    w.t.links.clicked(
      { menuItemId: `tb-link:open:t:${w.normalWindow}`, linkUrl: `https://${w.secret}.example/l` },
      { id: TAB_ONE, incognito: true },
    );
    await w.t.settle();
    expect(w.t.linkWindows).toHaveLength(1);
  },
  'the link menu: a private link to a target found': async (w) => {
    await linkWaiting(w);
  },
  // Firefox: the menu shown on a private page marks its targets; it offers none private.
  'the link menu shown on a private page': async (w) => {
    w.t.links.shown({ id: TAB_ONE, incognito: true });
    await w.t.links.build();
    expect([...w.t.linkMenuItems.values()].some((item) => item.title?.startsWith('⚠'))).toBe(true);
  },
  // Chrome: the menu built again for the private window in front; it offers none private.
  'the link menu with a private window in front': async (w) => {
    await w.t.links.build();
    w.t.links.focused(PRIVATE_WINDOW);
    await w.t.settle();
    await w.t.links.build();
    expect([...w.t.linkMenuItems.values()].some((item) => item.title?.startsWith('⚠'))).toBe(true);
  },
};

/** A link of the private window waiting in the small window ("Find a target …"): its token. */
async function linkWaiting(w: PrivateWorld): Promise<string> {
  w.t.links.clicked(
    {
      menuItemId: 'tb-link:find',
      linkUrl: `https://${w.secret}.example/link`,
      linkText: `Link ${w.secret}`,
    },
    { id: TAB_ONE, incognito: true },
  );
  await w.t.settle();
  return w.t.linkWindows.at(-1)!;
}

describe('the check itself', () => {
  it('finds a private address that went into a normal list, wherever it went', async () => {
    const w = await privateWorld();
    await savedWindow(w.t, 'leak', MAIN_LIST, `https://${w.secret}.example/leaked`);
    console.warn('Tab-Bat: could not open', `https://${w.secret}.example/leaked`);
    await expect(expectNoSink(w.t, w.secret)).rejects.toThrow(
      /database.*backup.*download folder.*export.*place lists\/.*console\.warn/s,
    );
  });

  it('finds a private title that went into the log, the settings or a normal list', async () => {
    const w = await privateWorld();
    const title = `Page ${titleSecret(w.secret)}`;
    w.t.logged.push({ kind: 'made-up', data: { title } });
    await fakeBrowser.storage.local.set({ madeUp: title });
    await fakeBrowser.storage.session.set({ madeUpToo: title });
    await savedWindow(w.t, 'leak', MAIN_LIST, 'https://example.com/leaked');
    await w.t.commit.inQueue((tree) => void tree.update<TabNode>('leak-tab', { title }));
    await w.t.settle();
    await expect(expectNoSink(w.t, w.secret)).rejects.toThrow(
      /database: leak-tab.*backup.*log made-up.*session madeUpToo.*storage\.local madeUp.*place /s,
    );
  });

  it('leaves a private title in a notice out, but not a private address there', async () => {
    const w = await privateWorld();
    w.t.said(`Restored ${titleSecret(w.secret)}`);
    await expectNoSink(w.t, w.secret, { ids: w.ids });
    w.t.said(`Restored https://${w.secret}.example/one`);
    await expect(expectNoSink(w.t, w.secret)).rejects.toThrow(/notice /);
  });

  it('finds the id of a private entry in the log', async () => {
    const w = await privateWorld();
    w.t.logged.push({ kind: 'made-up', data: { node: w.one, window: PRIVATE_WINDOW } });
    await expect(expectNoSink(w.t, w.secret, { ids: w.ids })).rejects.toThrow(/log made-up/);
  });

  it('finds an id used as a key in the log, also of a normal entry', async () => {
    const w = await privateWorld();
    const normal = w.t.state.sync.nodeOfTab(NORMAL_TAB)!.id;
    w.t.logged.push({ kind: 'made-up', data: { links: { [normal]: NORMAL_WINDOW } } });
    await expect(expectNoSink(w.t, w.secret, { ids: w.ids })).rejects.toThrow(
      /log made-up: id as key/,
    );
  });
});

describe('every message from a view, on a private window', () => {
  // The type of the table makes a missing row a compile error, which only `tsc` sees; this
  // makes it a failing test too, from the messages the handlers really take.
  it('has a row for each of them', async () => {
    const t = await background([MAIN]);
    expect(Object.keys(messages).sort()).toEqual([...t.viewMessages.messageTypes].sort());
  });

  rowTests(messages);

  it('undo steps that name private entries: shown in the history, stored nowhere', async () => {
    const w = await privateWorld();
    await send(w, { type: 'rename', nodeId: w.window, name: `Trip ${w.secret}` });
    await send(w, {
      type: 'batch',
      label: 'Move',
      step: 'moved',
      messages: [{ type: 'move', nodeId: w.saved, targetId: w.one, position: 'before' }],
    });
    await w.t.settle();
    const labels = w.t.commit.undoState().private!.undo.map((step) => step.label);
    expect(labels.some((label) => label.includes(w.secret))).toBe(true);
    await expectNoSink(w.t, w.secret, { ids: w.ids });
  });

  it('close and keep on a private group only closes its tabs: nothing of it is kept', async () => {
    const w = await privateWorld();
    const group = `group-${w.secret}`;
    // An open browser group around both open tabs, as its events bring it.
    await w.t.commit.inQueue((tree) => {
      tree.insert({ id: group, type: 'group', chromeGroupId: 7, color: 'blue' }, w.window, 0);
      tree.move(w.one, group);
      tree.move(w.two, group);
    });
    await w.t.settle();
    await send(w, { type: 'save-close', nodeId: group });
    await w.t.settle();
    // Closed in the browser, and gone from the tree, not kept as saved entries.
    expect(w.t.browserModel.tab(TAB_ONE)).toBeUndefined();
    expect(w.t.browserModel.tab(TAB_TWO)).toBeUndefined();
    for (const id of [w.one, w.two]) expect(w.t.state.sync.tree.get(id)).toBeUndefined();
    await expectNoSink(w.t, w.secret, {
      ids: { ...w.ids, nodes: [...(w.ids.nodes ?? []), group] },
    });
  });
});

describe('close the other tabs and keep them, in a private window', () => {
  it('closes nothing there: there is nothing to keep', async () => {
    const w = await privateWorld();
    await send(w, { type: 'save-close-others', nodeIds: [w.one] });
    await w.t.settle();
    expect(w.t.browserModel.tab(TAB_ONE)).toBeDefined();
    expect(w.t.browserModel.tab(TAB_TWO)).toBeDefined();
    expect(w.t.state.sync.tree.get(w.two)).toMatchObject({ chromeTabId: TAB_TWO });
  });
});

describe('every browser event, in a private window', () => {
  // The type above makes a missing row a compile error, which only `tsc` sees; this makes
  // it a failing test too, from the events the background really has.
  it('has a row for each of them', async () => {
    const t = await background([MAIN]);
    expect(Object.keys(events).sort()).toEqual(Object.keys(t.events).sort());
  });

  rowTests(events);
});

describe('every keyboard shortcut and the tab menu, in a private window', () => {
  rowTests(shortcuts);
});

describe('what the tracker does on its own', () => {
  it('its log takes out a private window that has no entry yet', async () => {
    const w = await privateWorld();
    // Known as private from its event; the browser cannot tell about it (yet).
    w.t.events.windowCreated({ id: OTHER_PRIVATE_WINDOW, incognito: true });
    await w.t.settle();
    w.t.log('made-up', { window: OTHER_PRIVATE_WINDOW, tab: TAB_ONE, node: w.one });
    expect(w.t.logged.at(-1)).toEqual({
      kind: 'made-up',
      data: { window: '(private)', tab: '(private)', node: '(private)' },
    });
    await expectNoSink(w.t, w.secret, { ids: w.ids });
  });

  it("its log takes out the browser group of a private window, also under a public tab's number", async () => {
    const w = await privateWorld();
    // The browser counts tabs and groups each on its own: the group's number is a normal tab's.
    const group = `group-${w.secret}`;
    await w.t.commit.inQueue((tree) => {
      tree.insert(
        { id: group, type: 'group', chromeGroupId: NORMAL_TAB, color: 'blue' },
        w.window,
        0,
      );
      tree.move(w.one, group);
    });
    await w.t.settle();
    w.t.log('made-up', { join: [{ group: NORMAL_TAB, tabs: [TAB_ONE] }] });
    expect(w.t.logged.at(-1)).toEqual({
      kind: 'made-up',
      data: { join: [{ group: '(private)', tabs: ['(private)'] }] },
    });
    await expectNoSink(w.t, w.secret, {
      ids: { ...w.ids, nodes: [...(w.ids.nodes ?? []), group] },
    });
  });

  it('its links between window nodes and browser windows leave the private window out', async () => {
    const w = await privateWorld();
    w.t.log('made-up', { links: windowLinks(w.t.state.sync.tree) });
    const links = w.t.logged.at(-1)?.data?.links as { node: string; window: unknown }[];
    expect(links.map((link) => link.window)).toEqual([NORMAL_WINDOW]);
    expect(JSON.stringify(links)).not.toContain(w.window);
    await expectNoSink(w.t, w.secret, { ids: w.ids });
  });

  it('its links take out the private browser window of a list that opens privately', async () => {
    const k = await kinds['list that opens privately']();
    k.t.log('made-up', { links: windowLinks(k.t.state.sync.tree) });
    const links = k.t.logged.at(-1)?.data?.links as { node: string; window: unknown }[];
    expect(links.map((link) => link.window)).toEqual(['(private)']);
    await expectNoSink(k.t, k.secret, { keptIn: LIST, ids: { numbers: [OPEN_WINDOW] } });
  });

  it('switching the page search on reads the open pages, never those of a private window', async () => {
    const w = await privateWorld();
    await readOpenPages(
      () => browser.tabs.query({}),
      (tabId, url) => {
        w.t.pageTexts.push({ tabId, url });
        return Promise.resolve();
      },
    );
    expect(w.t.pageTexts.map((page) => page.tabId)).toContain(NORMAL_TAB);
    await expectNoSink(w.t, w.secret, { ids: w.ids });
  });
});

// The kinds of private lists, and the paths that took entries out of them before.

type Kind =
  | 'private windows'
  | 'private list'
  | 'list that opens privately'
  | 'read-only private list'
  | 'locked list';

interface KindWorld {
  kind: Kind;
  t: TestBackground;
  secret: string;
  /** The stored list the secret belongs to; none for the private windows. */
  keptIn?: ListId;
  /** A window of the kind open in the browser, if any. */
  openWindow?: number;
  ids?: PrivateIds;
}

const LIST = listId('kept');
const OPEN_WINDOW = 9904;

/** A private list with its key here, a saved window in it, and a window of it open. */
async function privateList(info: Partial<ListInfo>, withKey = true): Promise<KindWorld> {
  const secret = newSecret();
  const list: ListInfo = { id: LIST, name: 'Kept', archiveSize: 50, private: true, ...info };
  // New windows go into the list at first, so that its open window starts there.
  const t = await background([MAIN, list], LIST);
  if (withKey) await keyStore(t.namespace).saveListKey(LIST, (await generateKey()).key);
  await savedWindow(t, 'saved-kept', LIST, `https://${secret}.example/saved`);
  await savedWindow(t, 'normal', MAIN_LIST, 'https://example.com/normal');
  const incognito = Boolean(info.openPrivately);
  if (incognito) t.lists.defaultPrivateList = LIST;
  const window = await openWindow(t, OPEN_WINDOW, incognito, [
    [OPEN_WINDOW * 10, `https://${secret}.example/open`],
  ]);
  expect(listOf(t.state.sync.tree.map, window)).toBe(LIST);
  t.lists.defaultList = MAIN_LIST;
  await t.settle();
  return { kind: 'private list', t, secret, keptIn: LIST, openWindow: OPEN_WINDOW };
}

const kinds: Record<Kind, () => Promise<KindWorld>> = {
  'private windows': async () => {
    const w = await privateWorld();
    return {
      kind: 'private windows',
      t: w.t,
      secret: w.secret,
      openWindow: PRIVATE_WINDOW,
      ids: w.ids,
    };
  },
  'private list': () => privateList({}),
  'list that opens privately': () => privateList({ openPrivately: true }),
  'read-only private list': async () => {
    const k = await privateList({});
    await closeWindow(k.t, OPEN_WINDOW);
    await k.t.lists.setStatus(LIST, 'passive');
    k.t.commit.enqueue(() => k.t.lists.applyListStatus());
    await k.t.settle();
    expect(k.t.lists.passiveRemotes()).toHaveLength(1);
    return { ...k, openWindow: undefined };
  },
  // A private list whose key is not here (decision 0011: locked on this device).
  'locked list': async () => {
    const k = await privateList({}, false);
    await lockedListsSetting.setValue([LIST]);
    return k;
  },
};

type Path = (k: KindWorld) => Promise<void>;

/** The offers to keep a closed private window's tabs, as the tree window got them. */
const offers = (t: TestBackground) => t.views.filter((view) => view.type === 'private-closed');

const paths: Record<string, Path> = {
  'as it is': async () => undefined,
  'its open window closes with "keep its tabs?" on, and every offer is taken': async (k) => {
    if (k.openWindow === undefined) return;
    k.t.state.privateClose = 'ask';
    const open = k.t.privateWindows.privateWindowOf(k.openWindow);
    // Keeping a private window's tabs is what the user asks for there (decision 0002).
    if (k.kind !== 'private windows' && open) {
      await k.t.fromView({ type: 'private-adopt', windows: [open] });
    }
    await closeWindow(k.t, k.openWindow);
    if (k.kind === 'private windows') return;
    for (const offer of offers(k.t)) {
      if (offer.type !== 'private-closed') continue;
      await k.t.fromView({ type: 'private-adopt', windows: [offer.window] });
      if (offer.sourceId !== undefined) {
        await k.t.fromView({
          type: 'private-update',
          nodeId: offer.sourceId,
          window: offer.window,
          opened: offer.opened,
        });
      }
    }
  },
  'undo after its open window closed': async (k) => {
    if (k.openWindow !== undefined) await closeWindow(k.t, k.openWindow);
    await k.t.fromView({ type: 'undo' });
    await k.t.fromView({ type: 'undo' });
  },
  'the latest backup restored': async (k) => {
    await k.t.fromView({ type: 'backup-now' });
    const latest = (await k.t.store.listBackups()).at(-1)!;
    await k.t.fromView({ type: 'restore-backup', id: latest.id });
  },
  'a file from when it was public, imported each into its list': async (k) => {
    if (k.keptIn === undefined) return;
    const window: TreeNode = {
      id: `older-${k.secret}`,
      type: 'window',
      parentId: ROOT_ID,
      children: [`older-tab-${k.secret}`],
      chromeWindowId: null,
      createdAt: 0,
      listId: k.keptIn,
    };
    const tab: TreeNode = {
      id: `older-tab-${k.secret}`,
      type: 'tab',
      parentId: window.id,
      children: [],
      chromeTabId: null,
      url: `https://${k.secret}.example/older`,
      title: `Older ${titleSecret(k.secret)}`,
      pinned: false,
      active: false,
    };
    const root: TreeNode = { id: ROOT_ID, type: 'root', parentId: null, children: [window.id] };
    const data = createBackup([root, window, tab], 1, [
      MAIN,
      { id: k.keptIn, name: 'Kept', archiveSize: 50 },
    ]);
    await k.t.fromView({ type: 'import', data, target: 'keep' });
  },
  'a backup before an update': async (k) => {
    const { update } = beforeUpdate({
      backup: backupBeforeUpdate(k.t.commit),
      reload: () => undefined,
      log: k.t.log,
      flushLog: () => Promise.resolve(),
      markTreeWindow: () => Promise.resolve(),
    });
    await update('9.9.9');
    expect((await k.t.store.listBackups()).map((b) => b.beforeUpdate)).toContain('9.9.9');
  },
  // Everything the tree holds, the never-stored entries too: as if they had been in the
  // database when it was upgraded. The backup made of it goes through the same filter.
  'a backup of the data kept before an upgrade of the database': async (k) => {
    const copy = {
      id: 1,
      fromVersion: 4,
      createdAt: Date.now(),
      nodes: structuredClone([...k.t.state.sync.tree.all()]),
      parked: await k.t.store.loadParked(),
    };
    await backupUpgradeCopies({
      ...upgradeCopiesOf(k.t.store, k.t.lists, () => 20, '9.9.9', k.t.log),
      copies: () => Promise.resolve([copy]),
    });
    expect((await k.t.store.listBackups()).map((b) => b.beforeUpdate)).toContain('9.9.9');
  },
  'the open windows taken into a normal list': async (k) => {
    await k.t.lists.handleMessage({ type: 'lists-take-open', listId: MAIN_LIST });
    await k.t.settle();
  },
  'copied and opened from read only': async (k) => {
    const remote = k.t.lists.passiveRemotes()[0];
    if (!remote) return;
    const tops = remote.nodes.find((node) => node.type === 'root')!.children;
    await k.t.fromView({ type: 'remote-copy', machineId: remote.machine.id, nodeIds: tops });
    const tabs = remote.nodes.flatMap((node) =>
      node.type === 'tab' ? [{ url: node.url, title: node.title }] : [],
    );
    await k.t.fromView({ type: 'remote-open', machineId: remote.machine.id, tabs, asWindow: true });
  },
  // Settings → Lists: "Close the open windows" of the list the private entries are kept in.
  'its open windows closed from the settings': async (k) => {
    if (k.keptIn === undefined) return;
    await k.t.lists.handleMessage({ type: 'lists-close-open', listId: k.keptIn });
    await k.t.settle();
    // It closed what was open, so that the sinks see the window as it was saved.
    if (k.openWindow !== undefined) {
      expect(k.t.browserModel.windows.has(k.openWindow)).toBe(false);
    }
  },
  'the list deleted': async (k) => {
    if (k.keptIn === undefined) return;
    await k.t.lists.handleMessage({ type: 'lists-delete', listId: k.keptIn });
    await k.t.settle();
    normalWindowClosed(k);
  },
  'the list left': async (k) => {
    if (k.keptIn === undefined) return;
    await k.t.lists.handleMessage({ type: 'lists-leave', listId: k.keptIn });
    await k.t.settle();
    normalWindowClosed(k);
  },
  'the list not loaded any more, its window the last one': async (k) => {
    if (k.keptIn === undefined) return;
    await k.t.lists.setStatus(k.keptIn, 'unloaded');
    k.t.commit.enqueue(() => k.t.lists.applyListStatus());
    await k.t.settle();
    if (k.openWindow === undefined) return;
    expect(k.t.browserModel.windows.has(k.openWindow)).toBe(false);
    if (k.kind !== 'list that opens privately') aNormalWindowIsOpen(k);
  },
  // "Add link to" on a page of its open window: into its own list without the yes, into a
  // normal one only with it (not given here).
  'a link from its open window, into its own list and into a normal one': async (k) => {
    const window =
      k.openWindow === undefined ? undefined : k.t.browserModel.windows.get(k.openWindow);
    const tabId = window?.tabs[0]?.id;
    if (!window || tabId === undefined) return;
    const link = async () => {
      k.t.links.clicked(
        { menuItemId: 'tb-link:find', linkUrl: `https://${k.secret}.example/link` },
        { id: tabId, incognito: Boolean(window.incognito) },
      );
      await k.t.settle();
      return k.t.linkWindows.at(-1)!;
    };
    await k.t.fromView({ type: 'link-add', token: await link(), targetId: 'normal' });
    if (k.keptIn === undefined) return;
    const own = await link();
    await k.t.fromView({ type: 'link-add', token: own, targetId: 'saved-kept' });
    // Within the list it is in: no question, also from a private window of it.
    if (k.kind === 'list that opens privately') {
      expect(k.t.views).toContainEqual({ type: 'link', token: own, added: true });
    }
  },
};

function aNormalWindowIsOpen(k: KindWorld): void {
  const normal = [...k.t.browserModel.windows.values()].filter((window) => !window.incognito);
  expect(normal).toHaveLength(1);
}

/** After its list is gone, a normal window is closed: a later start would take it for a new one. */
function normalWindowClosed(k: KindWorld): void {
  if (k.openWindow === undefined) return;
  const open = k.t.browserModel.windows.get(k.openWindow);
  // Leaving a locked list is refused (no backup without its key): the list stays, its window too.
  if (k.t.lists.lists.some((list) => list.id === k.keptIn)) {
    expect(k.kind).toBe('locked list');
    expect(open).toBeDefined();
    return;
  }
  if (k.kind === 'list that opens privately') expect(open?.incognito).toBe(true);
  else {
    expect(open).toBeUndefined();
    // It was the last normal window: with it the browser would quit, and bring it back.
    aNormalWindowIsOpen(k);
  }
}

/** Each kind of private list through each path, then every sink. */
function kindTests(): void {
  for (const [kind, setup] of Object.entries(kinds) as [Kind, () => Promise<KindWorld>][]) {
    describe(kind, () => {
      for (const [name, path] of Object.entries(paths)) {
        it(name, async () => {
          const k = await setup();
          k.kind = kind;
          await path(k);
          await k.t.settle();
          await expectNoSink(k.t, k.secret, {
            ...(k.keptIn !== undefined ? { keptIn: k.keptIn } : {}),
            ...(k.ids ? { ids: k.ids } : {}),
          });
        });
      }
    });
  }
}

describe('every kind of private list, through the paths that took entries out before', () => {
  kindTests();
});

// The same over the network: what the real clients send, and what the place keeps.
for (const [where, make] of [
  ['a WebDAV server', webdavPlace],
  ['the Tab-Bat server', serverPlace],
] as const) {
  describe(`syncing with ${where}`, () => {
    beforeAll(() => {
      newPlace = make;
    });
    afterAll(() => {
      newPlace = countedPlace;
    });

    it('the check finds a private address that was sent there', async () => {
      const w = await privateWorld();
      await savedWindow(w.t, 'leak', MAIN_LIST, `https://${w.secret}.example/leaked`);
      await expect(expectNoSink(w.t, w.secret)).rejects.toThrow(/(sent PUT|event of room) /);
      // The rounds went through: nothing refused, and the lists are there.
      expect(w.t.logged.filter((entry) => /error/.test(entry.kind))).toEqual([]);
      const place = w.t.place as NetworkPlace;
      expect([...place.files.files.keys()].some((path) => /(^|\/)devices\//.test(path))).toBe(true);
      expect(
        place.events.length + [...place.files.files.keys()].filter((p) => /events/.test(p)).length,
      ).toBeGreaterThan(0);
    });

    it('the check sees every request: to another address, as a Request, a body of bytes', async () => {
      const w = await privateWorld();
      // ignore: no place answers another address; the request left all the same.
      const leave = (input: RequestInfo, init?: RequestInit) => fetch(input, init).catch(() => {});
      await leave(`https://elsewhere.test/${w.secret}`);
      await leave(new Request('https://elsewhere.test/request', { method: 'PUT', body: w.secret }));
      await leave('https://elsewhere.test/bytes', {
        method: 'POST',
        body: new TextEncoder().encode(w.secret),
      });
      const sent = (w.t.place as NetworkPlace).sent.filter((r) => r.url.includes('elsewhere'));
      expect(sent.map(({ method, body }) => `${method} ${body}`)).toEqual([
        'GET ',
        `PUT ${w.secret}`,
        `POST ${w.secret}`,
      ]);
      await expect(expectNoSink(w.t, w.secret)).rejects.toThrow(/sent GET \/secret/);
    });

    describe('every message from a view, on a private window', () => {
      rowTests(messages);
    });

    describe('every browser event, in a private window', () => {
      rowTests(events);
    });

    describe('every keyboard shortcut and the tab menu, in a private window', () => {
      rowTests(shortcuts);
    });

    kindTests();
  });
}

describe('the device note', () => {
  // It names the windows open on this device by id, for "open on …" elsewhere.
  for (const kind of ['private windows', 'private list', 'list that opens privately'] as const) {
    it(`names no open window of ${kind}, only the normal ones`, async () => {
      const k = await kinds[kind]();
      const t = k.t;
      if (!t.browserModel.windows.has(NORMAL_WINDOW)) {
        await openWindow(t, NORMAL_WINDOW, false, [[NORMAL_TAB, 'https://example.com/normal']]);
      }
      await t.round();
      const store = t.place!.store as CountedStore;
      const path = [...store.files.keys()].find((name) => name.startsWith('devices/'))!;
      const device = path.slice('devices/'.length, -'.json'.length);
      const note = JSON.parse(
        await openText(undefined, store.files.get(path)!, { context: `presence|${device}` }),
      ) as { open: NodeId[] };
      const windowOf = (id: number) =>
        t.state.sync.tree
          .childrenOf(ROOT_ID)
          .find((node) => node.type === 'window' && node.chromeWindowId === id)!.id;
      expect(note.open).toEqual([windowOf(NORMAL_WINDOW)]);
      expect(note.open).not.toContain(windowOf(k.openWindow!));
    });
  }
});

describe('"keep its tabs?" is asked only for the private windows', () => {
  it('not for a window of a list that opens privately: it is kept there already', async () => {
    const k = await kinds['list that opens privately']();
    k.t.state.privateClose = 'ask';
    await closeWindow(k.t, OPEN_WINDOW);
    expect(offers(k.t)).toEqual([]);
  });

  /** The secret's pages kept in the main list, as saved tabs. */
  const keptInMain = async (t: TestBackground, secret: string) =>
    (await t.store.loadNodes()).filter(
      (n) =>
        n.type === 'tab' &&
        n.url.includes(secret) &&
        listOf(t.state.sync.tree.map, n.id) === MAIN_LIST,
    ).length;

  it('for a private window it is asked, and keeping takes its tabs (what the user asked for)', async () => {
    const w = await privateWorld();
    w.t.state.privateClose = 'ask';
    await closeWindow(w.t, PRIVATE_WINDOW);
    const [offer] = offers(w.t);
    expect(offer?.type === 'private-closed' && offer.window.tabs.length).toBe(2);
    if (offer?.type !== 'private-closed') return;
    await w.t.fromView({ type: 'private-adopt', windows: [offer.window] });
    expect(await keptInMain(w.t, w.secret)).toBe(2);
  });

  it('keeping an open private window takes it from the tree, also its saved tab', async () => {
    const w = await privateWorld();
    const open = w.t.privateWindows.privateWindowOf(PRIVATE_WINDOW)!;
    await w.t.fromView({ type: 'private-adopt', windows: [open] });
    expect(await keptInMain(w.t, w.secret)).toBe(3);
    expect(listOf(w.t.state.sync.tree.map, w.one)).toBe(PRIVATE_LIST);
  });

  it('"keep all private windows" leaves the windows of that list out', async () => {
    const k = await kinds['list that opens privately']();
    await k.t.fromView({ type: 'private-adopt', windows: [] });
    await expectNoSink(k.t, k.secret, { keptIn: LIST });
  });

  it('taking it in while open takes nothing out of that list', async () => {
    const k = await kinds['list that opens privately']();
    const open = k.t.privateWindows.privateWindowOf(OPEN_WINDOW)!;
    await k.t.fromView({ type: 'private-adopt', windows: [open] });
    expect(
      JSON.stringify((await k.t.store.loadNodes()).filter((n) => n.listId === MAIN_LIST)),
    ).not.toContain(k.secret);
  });
});
