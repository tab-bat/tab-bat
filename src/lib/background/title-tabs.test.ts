/**
 * The tabs opened to get a title, on their own: what happens to them in the browser, with a
 * small browser of the test's. How they stay out of the tree: `title-run.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Browser } from 'wxt/browser';
import { browser } from 'wxt/browser';
import type { TitleTabRecord } from '../tree/page-title';
import { TestTree } from '../tree/test-tree';
import type { Background } from './context';
import {
  CLOSED_BEFORE_MS,
  createTitleTabs,
  IN_FRONT_MS,
  parseRecords,
  TITLE_TAB_CREATE_MS,
  TITLE_TAB_LATE_MS,
} from './title-tabs';

type Tab = Browser.tabs.Tab;

const PAGE = 'https://example.com/page';

/** A browser with one window (1) whose tab 1 is in front, and the registry over it. */
function setUp(before: unknown = []) {
  const open = new Map<number, Tab>();
  const add = (id: number, more: Partial<Tab> = {}) => {
    const tab = { id, windowId: 1, index: open.size, url: PAGE, active: false, ...more } as Tab;
    open.set(id, tab);
    return tab;
  };
  add(1, { url: 'https://example.com/mine', active: true });
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('mine', 'w', { url: 'https://example.com/mine', chromeTabId: 1 });
  tree.tab('saved', 'w', { url: PAGE });
  const inFront = new Map<number, number>([[1, 1]]);
  const state = {
    inFront,
    sync: {
      nodeOfTab: (id: number) =>
        [...tree.nodes.values()].find((node) => node.type === 'tab' && node.chromeTabId === id),
      tree: {
        all: () => tree.nodes.values(),
        childrenOf: () => [...tree.nodes.values()].filter((node) => node.type === 'window'),
      },
    },
  } as unknown as Background['state'];
  const kept = { now: before, fails: false };
  const asUsual = { created: vi.fn(), windowCreated: vi.fn(), activated: vi.fn(), read: vi.fn() };
  const world = {
    open,
    add,
    kept,
    asUsual,
    tree,
    create: (properties: Browser.tabs.CreateProperties): Promise<Tab> =>
      Promise.resolve(add(100, { url: properties.url })),
    /** Closes tabs; a page that asks before it closes stays. */
    asks: false,
    front(id: number) {
      for (const tab of open.values()) tab.active = tab.id === id;
      return tabs.activated({ tabId: id, windowId: 1 });
    },
  };
  vi.spyOn(browser.tabs, 'create').mockImplementation(((p: Browser.tabs.CreateProperties) =>
    world.create(p)) as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) =>
    open.has(id) ? Promise.resolve(open.get(id)) : Promise.reject(new Error('gone'))) as never);
  vi.spyOn(browser.tabs, 'query').mockImplementation((() =>
    Promise.resolve([...open.values()])) as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((ids: number | number[]) => {
    for (const id of [ids].flat()) {
      if (world.asks || !open.delete(id)) continue;
      tabs.removed(id, { windowId: 1, isWindowClosing: false });
    }
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.tabs, 'update').mockImplementation(((
    id: number,
    change: { active?: boolean },
  ) => {
    if (change.active) world.front(id);
    return Promise.resolve(open.get(id));
  }) as never);
  const log = vi.fn();
  const tabs = createTitleTabs(
    { state, log },
    {
      records: {
        get: () => Promise.resolve(kept.now),
        set: (records) => {
          if (kept.fails) return Promise.reject(new Error('full'));
          kept.now = records;
          return Promise.resolve();
        },
      },
      asUsual,
    },
  );
  const openPage = () => tabs.open('saved', { url: PAGE, windowId: 1 });
  return { ...world, world, tabs, openPage, log };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Long enough that a tab closed before no longer explains one coming to the front. */
const LATER = CLOSED_BEFORE_MS + 100;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('opening', () => {
  it('not when it cannot be noted down first: a stop would leave it behind', async () => {
    const { kept, openPage } = setUp();
    kept.fails = true;
    expect(await openPage()).toBeUndefined();
    expect(browser.tabs.create).not.toHaveBeenCalled();
  });

  it('refused by the browser: no tab, nothing noted down, nothing left out any more', async () => {
    const { world, kept, tabs, openPage, add } = setUp();
    world.create = () => Promise.reject(new Error('no'));
    expect(await openPage()).toBeUndefined();
    await pass(0);
    expect(kept.now).toEqual([]);
    expect(tabs.created(add(2), undefined)).toBe(false);
  });

  it('a container that is gone: without it', async () => {
    const { world, tabs } = setUp();
    const made = world.create;
    world.create = (p) =>
      'cookieStoreId' in p ? Promise.reject(new Error('no container')) : made(p);
    const container = { url: PAGE, windowId: 1, cookieStoreId: 'firefox-container-9' };
    expect(await tabs.open('saved', container)).toBe(100);
  });

  it('a tab seen meanwhile only in a read brings the window to be read again', async () => {
    const { world, tabs, openPage, asUsual } = setUp();
    let answer = () => {};
    const made = world.create;
    world.create = (p) => new Promise((resolve) => (answer = () => void made(p).then(resolve)));
    const opening = openPage();
    await pass(0);
    expect(tabs.hides({ id: 2, windowId: 1 })).toBe(true);
    expect(tabs.hides({ id: 1, windowId: 1 })).toBe(false);
    expect(tabs.hides({ id: 3, windowId: 2 })).toBe(false);
    answer();
    await opening;
    expect(asUsual.read).toHaveBeenCalledWith(1);
    expect(tabs.hides({ id: 2, windowId: 1 })).toBe(false);
  });

  it('no answer at all: after a while a tab at that address is the user’s again', async () => {
    const { world, kept, tabs, openPage, asUsual, add } = setUp();
    world.create = () => new Promise(() => {});
    const opening = openPage();
    await pass(TITLE_TAB_CREATE_MS);
    expect(await opening).toBeUndefined();
    expect(tabs.created(add(2, { url: 'https://example.com/other' }), 1)).toBe(false);
    const same = add(3);
    expect(tabs.created(same, 1)).toBe(true);
    await pass(TITLE_TAB_LATE_MS);
    expect(asUsual.created).toHaveBeenCalledWith(same, 1);
    expect(kept.now).toEqual([]);
  });
});

describe('a private window opened for titles', () => {
  /** Opens it as window 50 with tab 100; `answer` holds back the browser's answer. */
  function withWindow(answer: Promise<void> = Promise.resolve()) {
    const one = setUp();
    vi.spyOn(browser.windows, 'create').mockImplementation((async () => {
      await answer;
      const tab = one.add(100, { windowId: 50, incognito: true });
      return { id: 50, incognito: true, tabs: [tab] };
    }) as never);
    const opened = one.tabs.openWindow('saved', PAGE);
    return { ...one, opened };
  }

  it('any tab in it, and any change there, is not for the tree', async () => {
    const { tabs, add, opened } = withWindow();
    await opened;
    const other = add(62, { windowId: 50, incognito: true });
    expect(tabs.created(other, undefined)).toBe(true);
    expect(tabs.updated(62, { title: 'Other' }, other)).toBe(true);
  });

  it('a tab that comes while another is being opened there: not for the tree, then the user’s', async () => {
    const { tabs, add, world, opened } = withWindow();
    await opened;
    let answer = () => {};
    world.create = (p) =>
      new Promise((resolve) => {
        answer = () => resolve(add(101, { url: p.url, windowId: 50, incognito: true }));
      });
    const opening = tabs.open('saved', { url: PAGE, windowId: 50 });
    await pass(0);
    const other = add(62, { url: 'https://example.com/own', windowId: 50, incognito: true });
    expect(tabs.created(other, undefined)).toBe(true);
    // It may be the one being opened, under an address the browser changed.
    expect(tabs.seenUsed(50)).toBe(false);
    answer();
    expect(await opening).toBe(101);
    expect(tabs.seenUsed(50)).toBe(true);
  });

  it('a tab there that does not close: not even its id in the log', async () => {
    const { tabs, opened, world, log } = withWindow();
    await opened;
    world.asks = true;
    const closing = tabs.close(100);
    await pass(3000);
    await closing;
    expect(tabs.stateOf(100)).toBe('taken');
    expect(log.mock.calls.map(([kind]) => kind as string)).not.toContain('title-tab-taken');
  });

  it('a tab that came and went while it opened is not handed on as created', async () => {
    let answer = () => {};
    const { tabs, add, opened, asUsual } = withWindow(new Promise((go) => (answer = go)));
    await pass(0);
    expect(tabs.created(add(80, { windowId: 8, incognito: true }), undefined)).toBe(true);
    tabs.removed(80, { windowId: 8, isWindowClosing: false });
    answer();
    await opened;
    expect(asUsual.created).not.toHaveBeenCalled();
  });

  it('a private window the tree knows is never taken for it', async () => {
    let answer = () => {};
    const { tabs, add, tree, opened } = withWindow(new Promise((go) => (answer = go)));
    tree.window('p', { chromeWindowId: 7 });
    await pass(0);
    expect(tabs.windowCreated({ id: 7, incognito: true })).toBe(false);
    expect(tabs.hidesWindow({ id: 7, incognito: true })).toBe(false);
    expect(tabs.created(add(70, { windowId: 7, incognito: true }), undefined)).toBe(false);
    // One it does not know may be it until the browser answers.
    expect(tabs.hidesWindow({ id: 8, incognito: true })).toBe(true);
    answer();
    await opened;
  });
});

describe('the user takes a tab over', () => {
  it.each<[string, Browser.tabs.OnUpdatedInfo]>([
    ['pins it', { pinned: true }],
    ['puts it into a tab group', { groupId: 4 }],
    ['unmutes it', { mutedInfo: { muted: false, reason: 'user' } }],
  ])('%s', async (_, change) => {
    const { tabs, openPage, open, asUsual } = setUp();
    await openPage();
    expect(tabs.updated(100, { status: 'complete' }, open.get(100)!)).toBe(true);
    expect(tabs.stateOf(100)).toBe('ours');
    tabs.updated(100, change, open.get(100)!);
    expect(tabs.stateOf(100)).toBe('taken');
    expect(asUsual.read).toHaveBeenCalledWith(1);
    await tabs.close(100);
    expect(open.has(100)).toBe(true);
    // An ordinary tab: its events are for the tree.
    expect(tabs.updated(100, change, open.get(100)!)).toBe(false);
    expect(tabs.moved(100)).toBe(false);
  });

  it('moves it to another window', async () => {
    const { tabs, openPage, open, asUsual } = setUp();
    await openPage();
    open.get(100)!.windowId = 2;
    expect(tabs.attached(100)).toBe(true);
    await pass(0);
    expect(tabs.stateOf(100)).toBe('taken');
    expect(asUsual.read).toHaveBeenCalledWith(2);
    expect(tabs.attached(1)).toBe(false);
  });
});

describe('a tab that comes to the front', () => {
  it('asks for a login: it closes', async () => {
    const { world, tabs, openPage, open } = setUp();
    await openPage();
    await pass(LATER);
    Object.assign(open.get(100)!, { status: 'loading', title: 'example.com' });
    world.front(100);
    await pass(IN_FRONT_MS);
    expect(open.has(100)).toBe(false);
    expect(tabs.stateOf(100)).toBe('gone');
  });

  it('only for a moment: nothing happens', async () => {
    const { world, tabs, openPage } = setUp();
    await openPage();
    world.front(100);
    world.front(1);
    await pass(IN_FRONT_MS);
    expect(tabs.stateOf(100)).toBe('ours');
  });

  it('as the last other tab closed or left: it closes, and the window with it', async () => {
    const { world, tabs, openPage, open } = setUp();
    await openPage();
    await pass(LATER);
    open.delete(1);
    tabs.detached(1, { oldWindowId: 1 });
    world.front(100);
    await pass(IN_FRONT_MS);
    expect([...open.keys()]).toEqual([]);
  });

  it('seen before its event: decided when it is to close', async () => {
    const { tabs, openPage, open } = setUp();
    await openPage();
    await pass(LATER);
    open.get(100)!.active = true;
    const closing = tabs.close(100);
    await pass(IN_FRONT_MS);
    await closing;
    expect(open.has(100)).toBe(true);
    expect(tabs.stateOf(100)).toBe('taken');
  });
});

describe('closing', () => {
  it('a page that does not let itself be closed becomes an ordinary tab', async () => {
    const { world, tabs, openPage, asUsual } = setUp();
    await openPage();
    world.asks = true;
    const closing = tabs.close(100);
    await pass(1000);
    await closing;
    expect(tabs.stateOf(100)).toBe('taken');
    expect(asUsual.read).toHaveBeenCalledWith(1);
  });

  it('a tab the browser replaced by another: that one closes', async () => {
    const { tabs, openPage, open, add } = setUp();
    await openPage();
    open.delete(100);
    add(101);
    expect(tabs.replaced(101, 100)).toBe(true);
    await pass(0);
    expect(open.has(101)).toBe(false);
    expect(tabs.replaced(3, 1)).toBe(false);
  });

  it('all at once, as the windows are about to close', async () => {
    const { tabs, openPage, open, kept } = setUp();
    await openPage();
    await tabs.closeAll();
    await pass(0);
    expect([...open.keys()]).toEqual([1]);
    expect(kept.now).toEqual([]);
    tabs.windowRemoved(1);
  });
});

describe('the next start', () => {
  const record: TitleTabRecord = { nodeId: 'saved', url: PAGE, windowId: 1, tabId: 100 };
  const start = (tabs: ReturnType<typeof setUp>['tabs'], same: boolean) =>
    tabs.atStart(() => Promise.resolve(same));

  it('closes what a stop left behind, hidden until it is gone', async () => {
    for (const same of [true, false]) {
      const { tabs, add, open, kept } = setUp([record]);
      add(100);
      expect(await start(tabs, same)).toBe(same);
      expect(tabs.hides({ id: 100, windowId: 1 })).toBe(true);
      await pass(0);
      expect([...open.keys()]).toEqual([1]);
      expect(kept.now).toEqual([]);
    }
  });

  it('the browser does not list its tabs: the notes stay for the start after', async () => {
    const { tabs, kept } = setUp([record]);
    vi.spyOn(browser.tabs, 'query').mockImplementation((() =>
      Promise.reject(new Error('no'))) as never);
    expect(await start(tabs, true)).toBe(false);
    expect(kept.now).toEqual([record]);
  });

  it('reads only notes as it writes them', () => {
    const opening = { nodeId: record.nodeId, url: record.url, windowId: record.windowId };
    const broken = [{ ...record, url: 1 }, { ...record, tabId: 'a' }, null, 'x', {}];
    expect(parseRecords([record, opening, ...broken])).toEqual([record, opening]);
    expect(parseRecords({ length: 1 })).toEqual([]);
  });
});
