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
async function closedWithOne(t: Background, list = MAIN_LIST, windowId = 1): Promise<void> {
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
  await pass(t, WINDOW_CLOSE_GRACE_MS + 100);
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

  it('when it wakes the background: the close is remembered, as id and time only', async () => {
    const kept = persisted('one-page-wake', LISTS);
    const before = await testBackground({ persisted: kept, lists: LISTS });
    await closedWithOne(before);
    await before.settle();
    expect(kept.session.closedLately).toEqual([['trip-main', expect.any(Number)]]);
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
