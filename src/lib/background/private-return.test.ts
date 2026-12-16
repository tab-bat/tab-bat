/**
 * A window of a private list whose windows are normal ones, coming back as a new window: from
 * the history, at a start, or while the background sleeps. Through the real queue, store,
 * tree and actions (see `test-background.ts`), with the time in the test's hand.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { t as texts } from '../i18n';
import { loadPageTexts, savePageText } from '../page-text';
import type { ListInfo } from '../tree/lists';
import { HOLD_SETTLE_MS } from '../tree/sync';
import { listId } from '../tree/test-tree';
import { MAIN_LIST, ROOT_ID, type TabNode, type WindowNode } from '../tree/types';
import { QUIT_OVER_MS } from './browser-actions/closing';
import { WINDOW_CLOSE_GRACE_MS } from './context';
import { persisted, testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const VAULT = listId('vault');
const WORK = listId('work');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  // A private list whose windows are normal windows.
  { id: VAULT, name: 'Vault', private: true, archiveSize: 50 },
];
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

/** A saved window; its pages were open when it closed. */
async function saved(t: Background, id: string, list: string, pages: string[]): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert(
      { id, type: 'window', chromeWindowId: null, createdAt: 0, listId: listId(list) },
      ROOT_ID,
    );
    for (const page of pages) {
      tree.insert(
        {
          id: `${id}-${page}`,
          type: 'tab',
          chromeTabId: null,
          url: url(page),
          title: page,
          pinned: false,
          active: false,
          openAtClose: true,
        },
        id,
      );
    }
  });
  await t.settle();
}

/** The browser opens a window with these pages, tab by tab; tab ids from `windowId` * 10. */
function opens(t: Background, windowId: number, pages: string[]): void {
  t.browserModel.open(windowId, false);
  t.events.windowCreated({ id: windowId, incognito: false });
  pages.forEach((page, i) =>
    t.events.tabCreated(t.browserModel.addTab(windowId, windowId * 10 + i, url(page))),
  );
}

/** The user closes a window in the browser. */
function closes(t: Background, windowId: number): void {
  const { tabs } = t.browserModel.windows.get(windowId)!;
  t.browserModel.windows.delete(windowId);
  for (const tab of tabs) t.events.tabRemoved(tab.id, { windowId, isWindowClosing: true });
  t.events.windowRemoved(windowId);
}

const windowOf = (t: Background, id: string) => t.state.sync.tree.get(id) as WindowNode;
const windows = (t: Background) => t.state.sync.tree.childrenOf(ROOT_ID) as WindowNode[];
const openTabs = (t: Background, id: string) =>
  t.state.sync.tree
    .childrenOf(id)
    .flatMap((n) => (n.type === 'tab' && n.chromeTabId !== null ? [n.chromeTabId] : []));
const notices = (t: Background) => JSON.stringify(t.views);
const RECOGNIZED = texts.background.windowAdopted('').slice(0, 20);

describe('undo after the window came back', () => {
  for (const name of ['Plans', undefined]) {
    it(`${name ? 'named' : 'unnamed'}: closed, reopened, undone, redone: it stays the one window of its list`, async () => {
      const t = await testBackground({ lists: LISTS });
      // Nothing may be opened a second time.
      const create = vi.spyOn(browser.windows, 'create');
      await saved(t, 'w', VAULT, ['a', 'b']);
      if (name) t.commit.enqueue(() => void t.state.sync.tree.update<WindowNode>('w', { name }));
      opens(t, 1, ['a', 'b']);
      await t.settle();
      await pass(t, HOLD_SETTLE_MS);
      expect(windowOf(t, 'w').chromeWindowId).toBe(1);

      closes(t, 1);
      await pass(t, WINDOW_CLOSE_GRACE_MS + 100);
      expect(windowOf(t, 'w').chromeWindowId).toBeNull();
      expect(t.commit.undoState().undo).toHaveLength(1);
      opens(t, 2, ['a', 'b']);
      await t.settle();
      await pass(t, HOLD_SETTLE_MS);

      // Used since: its pages alone no longer tell which window it is.
      t.events.tabCreated(t.browserModel.addTab(2, 22, url('c')));
      await t.settle();

      const stillOpen = async () => {
        expect(windows(t).map((n) => [n.id, n.listId, n.chromeWindowId])).toEqual([
          ['w', VAULT, 2],
        ]);
        expect(windowOf(t, 'w').archivedAt).toBeUndefined();
        expect(openTabs(t, 'w')).toEqual([20, 21, 22]);
        const stored = await t.store.loadNodes();
        expect(stored.filter((n) => n.type === 'window').map((n) => n.id)).toEqual(['w']);
        expect(stored.filter((n) => n.type === 'tab')).toHaveLength(3);
      };
      await stillOpen();
      await t.fromView({ type: 'undo' });
      await stillOpen();
      // Redo closes it again, in its own list.
      vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) => {
        closes(t, id);
        return Promise.resolve();
      }) as never);
      await t.fromView({ type: 'redo' });
      await pass(t, WINDOW_CLOSE_GRACE_MS + 100);
      expect(windows(t).map((n) => [n.id, n.listId, n.chromeWindowId])).toEqual([
        ['w', VAULT, null],
      ]);
      expect((await t.store.loadNodes()).filter((n) => n.type === 'tab')).toHaveLength(3);
      expect(create).not.toHaveBeenCalled();
      expect(t.logged.filter((entry) => entry.kind === 'crossing-refused')).toEqual([]);
    });
  }
});

describe('while it is not known whether a new window is one of a private list', () => {
  it('nothing of it is stored, backed up or read for the page search; then it is its own', async () => {
    const t = await testBackground({ lists: LISTS });
    await saved(t, 'w', VAULT, ['a', 'b']);
    await saved(t, 'n', MAIN_LIST, ['a', 'b', 'c', 'd']);
    const changes: string[] = [];
    const put = vi.spyOn(t.store, 'save').mockImplementation((change) => {
      changes.push(JSON.stringify(change));
      return Promise.resolve();
    });
    const backup = vi.spyOn(t.store, 'addBackup');
    // First a new tab, in the tree as ever, then the pages.
    t.browserModel.open(7, false);
    t.events.windowCreated({ id: 7, incognito: false });
    t.events.tabCreated(t.browserModel.addTab(7, 70, 'about:newtab'));
    await t.settle();
    changes.length = 0;
    backup.mockClear();
    t.browserModel.tab(70)!.url = url('a');
    const first = t.browserModel.windows.get(7)!.tabs[0]!;
    first.url = url('a');
    t.events.tabUpdated(70, { url: url('a') }, t.browserModel.tab(70)!);
    t.events.tabUpdated(70, { status: 'complete' }, t.browserModel.tab(70)!);
    t.events.tabCreated(t.browserModel.addTab(7, 71, url('b')));
    t.events.tabUpdated(71, { status: 'complete' }, t.browserModel.tab(71)!);
    await t.settle();
    expect(changes).toEqual([]);
    expect(backup).not.toHaveBeenCalled();
    expect(t.pageTexts).toEqual([]);
    expect(windowOf(t, 'w').chromeWindowId).toBeNull();

    await pass(t, HOLD_SETTLE_MS);
    expect(windowOf(t, 'w').chromeWindowId).toBe(7);
    expect(openTabs(t, 'w')).toEqual([70, 71]);
    expect(windowOf(t, 'n').chromeWindowId).toBeNull();
    expect(notices(t)).toContain(RECOGNIZED);
    expect(t.pageTexts).toEqual([]);
    expect(put).toHaveBeenCalled();
  });

  it('its tabs came so slowly that it was in a normal list for a while: the page texts go', async () => {
    const t = await testBackground({ lists: LISTS });
    await saved(t, 'w', VAULT, ['a', 'b']);
    await savePageText(url('other'), 'other');
    opens(t, 7, ['a']);
    await t.settle();
    await pass(t, HOLD_SETTLE_MS);
    expect(windows(t)).toHaveLength(2);
    await savePageText(url('a'), 'read meanwhile');
    t.events.tabCreated(t.browserModel.addTab(7, 71, url('b')));
    await t.settle();
    await pass(t, HOLD_SETTLE_MS);
    expect(windows(t).map((n) => [n.id, n.chromeWindowId])).toEqual([['w', 7]]);
    await vi.waitFor(async () =>
      expect([...(await loadPageTexts()).keys()]).toEqual([url('other')]),
    );
  });

  it('the background stops before it is decided: waking holds it back again, then decides', async () => {
    const kept = persisted('return-stop', LISTS);
    const before = await testBackground({ persisted: kept });
    await saved(before, 'w', VAULT, ['a', 'b']);
    await saved(before, 'n', MAIN_LIST, ['a', 'b', 'c', 'd']);
    opens(before, 7, ['a', 'b']);
    await before.settle();
    vi.clearAllTimers();

    const t = await testBackground({ persisted: kept });
    expect(windows(t).map((n) => n.chromeWindowId)).toEqual([null, null]);
    await pass(t, HOLD_SETTLE_MS);
    expect(windowOf(t, 'w').chromeWindowId).toBe(7);
    expect(windows(t)).toHaveLength(2);
    expect(notices(t)).toContain(RECOGNIZED);
  });

  it('it woke the background itself: it goes to its list all the same', async () => {
    const kept = persisted('return-wake', LISTS);
    const before = await testBackground({ persisted: kept });
    await saved(before, 'w', VAULT, ['a', 'b']);
    vi.clearAllTimers();
    kept.browserModel.open(7, false);
    kept.browserModel.addTab(7, 70, url('a'));
    kept.browserModel.addTab(7, 71, url('b'));

    const t = await testBackground({ persisted: kept });
    await pass(t, HOLD_SETTLE_MS);
    expect(windows(t).map((n) => [n.id, n.chromeWindowId])).toEqual([['w', 7]]);
    expect((t.state.sync.tree.get('w-a') as TabNode).chromeTabId).toBe(70);
    expect((await t.store.loadNodes()).filter((n) => n.type === 'window')).toHaveLength(1);
  });
});

describe('what happens in the second a window is held back', () => {
  const HOME = 'home';
  /** A closed window of the private list with the home page, and the browser opening windows. */
  async function withHome() {
    const t = await testBackground({ lists: [...LISTS, { id: WORK, name: 'Work' }] });
    await saved(t, 'w', VAULT, [HOME, 'b']);
    vi.spyOn(browser.windows, 'create').mockImplementation((() => {
      t.browserModel.open(5, false);
      t.events.windowCreated({ id: 5, incognito: false });
      t.events.tabCreated(t.browserModel.addTab(5, 50, url(HOME)));
      return Promise.resolve({ id: 5 });
    }) as never);
    vi.spyOn(browser.windows, 'getLastFocused').mockRejectedValue(new Error('No window'));
    vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) => {
      closes(t, id);
      return Promise.resolve();
    }) as never);
    return t;
  }
  const open = (t: Background, id: number) => windows(t).find((n) => n.chromeWindowId === id);

  it('a new window Tab-Bat opens with such a page goes into its list, at its place, at once', async () => {
    const t = await withHome();
    await t.fromView({ type: 'new-window-in-list', listId: WORK });
    expect(open(t, 5)?.listId).toBe(WORK);
    await pass(t, HOLD_SETTLE_MS);
    expect(open(t, 5)?.listId).toBe(WORK);

    const after = await withHome();
    await saved(after, 'first', MAIN_LIST, ['x']);
    await saved(after, 'second', MAIN_LIST, ['y']);
    await after.fromView({ type: 'new-window-after', afterId: 'first' });
    const order = windows(after).map((n) => n.chromeWindowId ?? n.id);
    expect(order.indexOf(5)).toBe(order.indexOf('first') + 1);
  });

  it('its focus counts: the next new window goes into its list', async () => {
    const t = await withHome();
    await saved(t, 'n', MAIN_LIST, ['home', 'b', 'c', 'd']);
    opens(t, 1, ['other']);
    t.events.focusChanged(1);
    await t.settle();
    await vi.advanceTimersByTimeAsync(10);
    opens(t, 7, [HOME, 'b']);
    t.events.tabActivated({ tabId: 71, windowId: 7 });
    t.events.focusChanged(7);
    await t.settle();
    expect(windowOf(t, 'w').chromeWindowId).toBeNull();
    const noted = vi.spyOn(t.lists, 'noteFocusedList');
    await pass(t, HOLD_SETTLE_MS);
    expect(windowOf(t, 'w').chromeWindowId).toBe(7);
    expect(noted).toHaveBeenCalledWith(7);
    opens(t, 8, ['new']);
    await t.settle();
    expect(open(t, 8)?.listId).toBe(VAULT);
  });

  it('"Close all" and "Close and keep" save it too', async () => {
    const all = await withHome();
    opens(all, 7, [HOME]);
    await all.settle();
    expect(open(all, 7)).toBeUndefined();
    await all.fromView({ type: 'save-close-all' });
    expect(all.browserModel.windows.size).toBe(0);
    const homes = () =>
      [...all.state.sync.tree.all()].filter((n) => n.type === 'tab' && n.url === url(HOME));
    expect(homes()).toHaveLength(2);

    const one = await withHome();
    opens(one, 7, [HOME]);
    await one.settle();
    vi.spyOn(browser.windows, 'getLastFocused').mockResolvedValue({
      id: 7,
      incognito: false,
      tabs: [{ id: 70, active: true }],
    } as never);
    one.commit.enqueue(() => one.actions.saveCloseCurrent('window'));
    await one.settle();
    expect(one.browserModel.windows.size).toBe(0);
    expect(windows(one)).toHaveLength(2);
  });

  it('"Close and keep" on its first blank entry keeps the pages that came since', async () => {
    const t = await withHome();
    await saved(t, 'n', MAIN_LIST, [HOME, 'b', 'c', 'd']);
    t.browserModel.open(7, false);
    t.events.windowCreated({ id: 7, incognito: false });
    t.events.tabCreated(t.browserModel.addTab(7, 70, 'about:newtab'));
    await t.settle();
    const entry = open(t, 7)!.id;
    t.browserModel.windows.get(7)!.tabs[0]!.url = url(HOME);
    t.events.tabUpdated(70, { url: url(HOME) }, t.browserModel.tab(70)!);
    t.events.tabCreated(t.browserModel.addTab(7, 71, url('b')));
    await t.settle();
    await t.fromView({ type: 'save-close', nodeId: entry });
    // It was the private list's window: closed there, nothing in the main list.
    expect(
      windows(t)
        .map((n) => [n.id, n.chromeWindowId])
        .sort(),
    ).toEqual([
      ['n', null],
      ['w', null],
    ]);
  });
});

describe('"Save all and quit"', () => {
  it('that does not end the browser is forgotten: a window stays open, or a new one opens', async () => {
    for (const stays of [true, false]) {
      const t = await testBackground({ lists: LISTS });
      await saved(t, 'w', VAULT, ['a', 'b']);
      opens(t, 1, ['a', 'b']);
      await t.settle();
      vi.spyOn(browser.windows, 'getAll').mockResolvedValue((stays ? [{ id: 9 }] : []) as never);
      vi.spyOn(browser.windows, 'remove').mockResolvedValue(undefined as never);
      await t.fromView({ type: 'save-close-quit' });
      expect(t.savedAtQuit).toEqual(['w']);
      await pass(t, QUIT_OVER_MS);
      expect(t.savedAtQuit).toEqual(stays ? [] : ['w']);
      t.events.windowCreated({ id: 8, incognito: false });
      await t.settle();
      expect(t.savedAtQuit).toEqual([]);
    }
  });

  it('keeps which windows it saved, before the first one closes; "Close all" does not', async () => {
    const t = await testBackground({ lists: LISTS });
    await saved(t, 'w', VAULT, ['a', 'b']);
    opens(t, 1, ['a', 'b']);
    await t.settle();
    await pass(t, HOLD_SETTLE_MS);
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([] as never);
    const keptAtClose: string[][] = [];
    vi.spyOn(browser.windows, 'remove').mockImplementation((() => {
      keptAtClose.push([...t.savedAtQuit]);
      return Promise.resolve();
    }) as never);
    await t.fromView({ type: 'save-close-quit' });
    expect(keptAtClose).toEqual([['w']]);
    t.savedAtQuit.length = 0;
    t.commit.enqueue(() => void t.actions.saveAndCloseAll());
    await t.settle();
    expect(t.savedAtQuit).toEqual([]);
  });
});
