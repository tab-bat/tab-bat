/**
 * A saved window that had one tab open comes back from the browser's history: through the real
 * queue, store, tree and actions (see `test-background.ts`), with the browser's events as
 * measured in Chrome and in Firefox.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t as texts } from '../i18n';
import type { ListInfo } from '../tree/lists';
import { listId } from '../tree/test-tree';
import { MAIN_LIST, ROOT_ID, type TabNode, type WindowNode } from '../tree/types';
import { WINDOW_CLOSE_GRACE_MS } from './context';
import { persisted, testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const VAULT = listId('vault');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, archiveSize: 50 },
];
const PLACE = { left: 100, top: 80, width: 900, height: 700 };
const url = (page: string) => `https://example.com/${page}`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function pass(t: Background, ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await t.settle();
}

/** A saved window "Trip" of b, a, c in a list: opened with a only, closed in the browser. */
async function closedWithOne(
  t: Background,
  list = MAIN_LIST,
  windowId = 1,
  wait = WINDOW_CLOSE_GRACE_MS + 100,
): Promise<void> {
  const id = `trip-${list}`;
  const tabId = windowId * 10;
  t.browserModel.open(windowId, false);
  Object.assign(t.browserModel.windows.get(windowId)!, { state: 'normal', bounds: PLACE });
  t.browserModel.addTab(windowId, tabId, url('a'));
  t.commit.enqueue(() => {
    const { sync } = t.state;
    sync.tree.insert(
      { id, type: 'window', name: 'Trip', chromeWindowId: null, createdAt: 0, listId: list },
      ROOT_ID,
    );
    for (const page of ['b', 'a', 'c']) {
      sync.tree.insert(
        {
          id: `${id}-${page}`,
          type: 'tab',
          chromeTabId: null,
          url: url(page),
          title: page,
          pinned: false,
          active: false,
        },
        id,
      );
    }
    sync.linkWindow(id, windowId);
    sync.linkTab(`${id}-a`, t.browserModel.windows.get(windowId)!.tabs[0]!);
    sync.syncWindow(t.browserModel.windows.get(windowId)!);
  });
  await t.settle();
  t.browserModel.windows.delete(windowId);
  t.events.tabRemoved(tabId, { windowId, isWindowClosing: true });
  t.events.windowRemoved(windowId);
  await pass(t, wait);
}

/** The browser has window 7 with the page, at the old place; its tab 70 as the events tell it. */
function inBrowser(model: Background['browserModel']) {
  model.open(7, false);
  Object.assign(model.windows.get(7)!, { state: 'normal', bounds: PLACE });
  return model.addTab(7, 70, url('a'));
}

/** As Chrome tells of a window it brings back. */
function comesInChrome(t: Background): void {
  const tab = t.browserModel.tab(70) ?? inBrowser(t.browserModel);
  t.events.windowCreated({ id: 7, incognito: false });
  t.events.tabCreated({ ...tab, status: 'loading', pendingUrl: url('a') });
}

const windows = (t: Background) => t.state.sync.tree.childrenOf(ROOT_ID) as WindowNode[];
const links = (t: Background) => windows(t).map((n) => [n.id, n.chromeWindowId]);
const RECOGNIZED = texts.background.windowAdopted(texts.background.quoted('Trip'));

describe('a saved window with one tab open comes back', () => {
  it('is said and can be undone: then the new window stands beside it', async () => {
    const t = await testBackground();
    await closedWithOne(t);
    comesInChrome(t);
    await t.settle();
    expect(links(t)).toEqual([['trip-main', 7]]);
    expect(t.state.sync.nodeOfTab(70)?.id).toBe('trip-main-a');
    expect(t.views).toContainEqual({ type: 'notice', message: RECOGNIZED });
    await t.fromView({ type: 'undo' });
    await pass(t, 2000);
    expect(links(t)).toContainEqual(['trip-main', null]);
    expect(windows(t).filter((w) => w.chromeWindowId === 7)).toHaveLength(1);
    const stored = await t.store.loadNodes();
    expect(stored.filter((n) => n.type === 'tab' && n.parentId === 'trip-main')).toHaveLength(3);
  });

  it('in Firefox: the title comes before the address, the place last', async () => {
    const t = await testBackground({ hasBoundsEvent: false, unpinsBeforeClose: false });
    await closedWithOne(t);
    const tab = inBrowser(t.browserModel);
    const inModel = t.browserModel.windows.get(7)!;
    // As the browser answers a read in that moment.
    inModel.tabs[0]!.url = 'about:blank';
    inModel.bounds = { ...PLACE, left: 0 };
    const blank = { ...tab, url: 'about:blank', status: 'complete' } as typeof tab;
    t.events.windowCreated({ id: 7, incognito: false });
    t.events.tabCreated({ ...blank, title: 'New Tab' });
    t.events.tabUpdated(70, { title: blank.title }, blank);
    await t.settle();
    inModel.tabs[0]!.url = url('a');
    const there = { ...tab, status: 'loading' } as typeof tab;
    t.events.tabUpdated(70, { status: 'loading', url: url('a') }, there);
    await t.settle();
    expect(links(t)).toContainEqual(['trip-main', null]);
    inModel.bounds = PLACE;
    t.events.tabUpdated(70, { status: 'complete' }, { ...there, status: 'complete' });
    await t.settle();
    expect(links(t)).toEqual([['trip-main', 7]]);
  });

  it('when it wakes the background: the close is remembered, without address or title', async () => {
    const kept = persisted('one-page-wake', LISTS);
    const before = await testBackground({ persisted: kept, lists: LISTS });
    await closedWithOne(before);
    await before.settle();
    expect(kept.session.closedLately).toMatchObject([[1, { nodeId: 'trip-main', count: 1 }]]);
    expect(JSON.stringify(kept.session.closedLately)).not.toMatch(/example|"title"|"url"/);
    vi.clearAllTimers();
    inBrowser(kept.browserModel);

    const t = await testBackground({ persisted: kept, lists: LISTS });
    comesInChrome(t);
    await t.settle();
    expect(links(t)).toEqual([['trip-main', 7]]);
    expect((t.state.sync.tree.get('trip-main-a') as TabNode).chromeTabId).toBe(70);
  });

  it('of a private list: not taken, and not remembered in the session', async () => {
    const kept = persisted('one-page-private', LISTS);
    const t = await testBackground({ persisted: kept, lists: LISTS });
    await closedWithOne(t, VAULT);
    comesInChrome(t);
    await pass(t, 3000);
    expect(kept.session.closedLately ?? []).toEqual([]);
    expect(links(t)).toContainEqual(['trip-vault', null]);
    expect(windows(t).find((w) => w.chromeWindowId === 7)?.listId).toBe(MAIN_LIST);
  });
});

/** The page of the tab brought back is there: the events that follow its first ones. */
async function loads(t: Background, tabId = 70): Promise<void> {
  const tab = t.browserModel.tab(tabId)!;
  t.events.tabUpdated(tabId, { status: 'loading', url: tab.url }, { ...tab, status: 'loading' });
  t.events.tabUpdated(tabId, { status: 'complete' }, { ...tab, status: 'complete' });
  await t.settle();
}

/** The windows as [name, browser window, pages of its open tabs]. */
const open = (t: Background) =>
  windows(t)
    .filter((w) => w.chromeWindowId !== null && w.closingSince === undefined)
    .map((w) => [
      w.name,
      w.chromeWindowId,
      t.state.sync.tree
        .descendantsOf(w.id)
        .flatMap((n) => (n.type === 'tab' && n.chromeTabId !== null ? [n.url] : [])),
    ]);

describe('undo of the recognition', () => {
  it('holds when the page loads after it; redo and undo again too', async () => {
    const t = await testBackground();
    await closedWithOne(t);
    comesInChrome(t);
    await t.settle();
    for (let round = 0; round < 2; round++) {
      await t.fromView({ type: 'undo' });
      await loads(t);
      expect(open(t)).toEqual([[undefined, 7, [url('a')]]]);
      expect(links(t)).toContainEqual(['trip-main', null]);
      await t.fromView({ type: 'redo' });
      await loads(t);
      expect(open(t)).toEqual([['Trip', 7, [url('a')]]]);
    }
    expect(t.views.filter((v) => JSON.stringify(v).includes(RECOGNIZED))).toHaveLength(1);
  });

  it('separates them also when the window came back before its close was finished', async () => {
    const t = await testBackground();
    await closedWithOne(t, MAIN_LIST, 1, 300);
    expect(windows(t)[0]!.closingSince).toBeDefined();
    comesInChrome(t);
    await t.settle();
    await loads(t);
    expect(open(t)).toEqual([['Trip', 7, [url('a')]]]);
    expect(windows(t)).toHaveLength(1);
    // The close, then the recognition.
    expect(t.commit.undoState().undo).toHaveLength(2);
    await t.fromView({ type: 'undo' });
    await loads(t);
    await pass(t, WINDOW_CLOSE_GRACE_MS + 100);
    expect(open(t)).toEqual([[undefined, 7, [url('a')]]]);
    expect(links(t)).toContainEqual(['trip-main', null]);
    expect((t.state.sync.tree.get('trip-main-a') as TabNode).openAtClose).toBe(true);
    await t.fromView({ type: 'redo' });
    await loads(t);
    expect(open(t)).toEqual([['Trip', 7, [url('a')]]]);
  });
});

describe('another closed window the tree knows too little of', () => {
  /** An unnamed window 2 at the same place with these pages, and saved entries, closed. */
  async function closesAnother(t: Background, pages: string[], saved: string[]): Promise<void> {
    t.browserModel.open(2, false);
    Object.assign(t.browserModel.windows.get(2)!, { state: 'normal', bounds: PLACE });
    t.events.windowCreated({ id: 2, incognito: false });
    pages.forEach((page, i) => t.browserModel.addTab(2, 20 + i, url(page)));
    pages.forEach((_, i) =>
      t.events.tabCreated({ ...t.browserModel.tab(20 + i)!, url: '', title: '', pendingUrl: 'x' }),
    );
    await t.settle();
    const window = windows(t).find((w) => w.chromeWindowId === 2)!;
    t.commit.enqueue(() => {
      for (const page of saved) {
        const tab = { type: 'tab' as const, chromeTabId: null, pinned: false, active: false };
        t.state.sync.tree.insert(
          { ...tab, id: `s-${page}`, url: url(page), title: page },
          window.id,
        );
      }
    });
    await t.settle();
    t.browserModel.windows.delete(2);
    pages.forEach((_, i) => t.events.tabRemoved(20 + i, { windowId: 2, isWindowClosing: true }));
    t.events.windowRemoved(2);
    await pass(t, WINDOW_CLOSE_GRACE_MS + 100);
  }
  const NO_ARCHIVE: ListInfo[] = [{ id: MAIN_LIST, name: 'Main', archiveSize: 0 }];

  for (const [what, lists, saved] of [
    ['with saved entries, its open tabs in the archive', LISTS, ['x']],
    ['gone, without an archive', NO_ARCHIVE, []],
  ] as const) {
    for (const asleep of [false, true]) {
      it(`${what}${asleep ? ', after a sleep' : ''}: what comes back is not taken for the saved one`, async () => {
        for (const pages of [['a', 'd', 'e'], ['a']]) {
          const kept = persisted('one-page-doubt', lists as ListInfo[]);
          let t = await testBackground({ persisted: kept, lists: lists as ListInfo[] });
          await closedWithOne(t);
          await closesAnother(t, pages, [...saved]);
          expect(JSON.stringify(kept.session.closedLately)).not.toContain('example.com');
          if (asleep) {
            vi.clearAllTimers();
            t = await testBackground({ persisted: kept, lists: lists as ListInfo[] });
          }
          // One tab after the other.
          t.browserModel.open(7, false);
          Object.assign(t.browserModel.windows.get(7)!, { state: 'normal', bounds: PLACE });
          t.events.windowCreated({ id: 7, incognito: false });
          for (const [i, page] of pages.entries()) {
            t.events.tabCreated(t.browserModel.addTab(7, 70 + i, url(page)));
            await t.settle();
          }
          await pass(t, 3000);
          expect(links(t)).toContainEqual(['trip-main', null]);
          expect(open(t)).toEqual([[undefined, 7, pages.map(url)]]);
        }
      });
    }
  }
});

describe('what is not the window coming back', () => {
  it('a window that was open already, with only its tab new', async () => {
    const t = await testBackground();
    t.browserModel.open(7, false);
    Object.assign(t.browserModel.windows.get(7)!, { state: 'normal', bounds: PLACE });
    t.events.windowCreated({ id: 7, incognito: false });
    t.events.tabCreated(t.browserModel.addTab(7, 71, url('other')));
    await t.settle();
    await closedWithOne(t);
    await pass(t, 60_000);
    t.events.tabCreated(t.browserModel.addTab(7, 70, url('a')));
    await t.settle();
    t.browserModel.removeTab(71);
    t.events.tabRemoved(71, { windowId: 7, isWindowClosing: false });
    await loads(t);
    expect(links(t)).toContainEqual(['trip-main', null]);
  });

  it('nor one whose new tab wakes the background', async () => {
    const kept = persisted('one-page-old-window', LISTS);
    await closedWithOne(await testBackground({ persisted: kept, lists: LISTS }));
    vi.clearAllTimers();
    const tab = inBrowser(kept.browserModel);
    const t = await testBackground({ persisted: kept, lists: LISTS });
    t.events.tabCreated(tab);
    await loads(t);
    expect(links(t)).toContainEqual(['trip-main', null]);
  });

  it('nothing is noted of a private window', async () => {
    const t = await testBackground();
    t.browserModel.open(8, true);
    t.events.windowCreated({ id: 8, incognito: true });
    const tab = { ...t.browserModel.addTab(8, 80, url('a')), incognito: true };
    t.events.tabCreated(tab);
    await t.settle();
    const { reopened } = t.state;
    expect([reopened.windowIsNew(8), reopened.cameAt(80)]).toEqual([false, undefined]);
    t.browserModel.windows.delete(8);
    t.events.tabRemoved(80, { windowId: 8, isWindowClosing: true });
    t.events.windowRemoved(8);
    await pass(t, WINDOW_CLOSE_GRACE_MS + 100);
    expect(reopened.closings()).toEqual([]);
  });

  it('while it waits, no weaker rule puts it into another window with that page', async () => {
    const t = await testBackground();
    await closedWithOne(t);
    const tab = { type: 'tab' as const, chromeTabId: null, pinned: false, active: false };
    t.commit.enqueue(() => {
      const { tree } = t.state.sync;
      const window = { type: 'window' as const, chromeWindowId: null, createdAt: 0 };
      tree.insert({ ...window, id: 'only', name: 'Only a', listId: MAIN_LIST }, ROOT_ID);
      tree.insert({ ...tab, id: 'only-a', url: url('a'), title: 'a' }, 'only');
      tree.insert({ ...window, id: 'two', name: 'Two', listId: MAIN_LIST }, ROOT_ID);
      for (const page of ['a', 'd']) {
        const id = `two-${page}`;
        tree.insert({ ...tab, id, url: url(page), title: page, openAtClose: true }, 'two');
      }
    });
    await t.settle();
    comesInChrome(t);
    await loads(t);
    expect(links(t)).toContainEqual(['only', null]);
    await pass(t, 1500);
    expect(open(t)).toEqual([['Trip', 7, [url('a')]]]);
  });

  it('the window is read for each update only while it has a single tab', async () => {
    const t = await testBackground();
    t.browserModel.open(7, false);
    t.events.windowCreated({ id: 7, incognito: false });
    for (const i of [0, 1, 2]) t.events.tabCreated(t.browserModel.addTab(7, 70 + i, url(`p${i}`)));
    await t.settle();
    const read = vi.spyOn(t.state.sync, 'syncWindow');
    for (const i of [0, 1, 2]) await loads(t, 70 + i);
    expect(read).not.toHaveBeenCalled();
  });
});
