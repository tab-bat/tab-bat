/**
 * A window the browser brings back at its start with only its pinned tabs, beside a new tab
 * (Firefox does so for the last window that closed): the saved window takes it over, and one
 * worked tab by tab opens its next tab in place of the new tab. Through the real queue, tree
 * and actions (see `test-background.ts`), against a fake browser.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { ROOT_ID, type TabNode, type WindowNode } from '../tree/types';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

afterEach(() => vi.restoreAllMocks());

const PINNED = 'https://example.com/start';
const NEW_TAB = 'about:newtab';

/** The browser's tabs as far as opening a tab and closing one use them; calls noted. */
function fakeBrowser(t: Background) {
  const created: Browser.tabs.CreateProperties[] = [];
  const removed: number[] = [];
  let nextTabId = 100;
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  vi.spyOn(browser.runtime, 'getPlatformInfo').mockResolvedValue({ os: 'linux' } as never);
  vi.spyOn(browser.windows, 'getAll').mockImplementation((() =>
    Promise.resolve([...t.browserModel.windows.values()])) as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'create').mockImplementation(((props: Browser.tabs.CreateProperties) => {
    created.push(props);
    return Promise.resolve(t.browserModel.addTab(props.windowId!, nextTabId++, props.url!));
  }) as never);
  vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'move').mockResolvedValue([] as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((id: number) => {
    removed.push(id);
    const windowId = t.browserModel.tab(id)?.windowId ?? -1;
    t.browserModel.removeTab(id);
    t.events.tabRemoved(id, { windowId, isWindowClosing: false });
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.tabs, 'query').mockImplementation(((query: { windowId?: number }) =>
    Promise.resolve(
      (t.browserModel.windows.get(query.windowId!)?.tabs ?? []).map((tab) =>
        t.browserModel.tab(tab.id)!,
      ),
    )) as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) => {
    const tab = t.browserModel.tab(id);
    return tab ? Promise.resolve(tab) : Promise.reject(new Error('No tab'));
  }) as never);
  return { created, removed };
}

/**
 * A saved window from before the start: its pinned start tab (open when it closed), then
 * tabs a and b; `window` its settings.
 */
async function savedWindow(t: Background, window: Partial<WindowNode>): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, name: 'Reading', ...window },
      ROOT_ID,
    );
    const tab = (id: string, url: string, fields: Partial<TabNode> = {}) =>
      tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: null,
          url,
          title: id,
          pinned: false,
          active: false,
          ...fields,
        },
        'w',
      );
    tab('p', PINNED, { pinned: true, openAtClose: true });
    tab('a', 'https://example.com/a');
    tab('b', 'https://example.com/b');
  });
  await t.settle();
}

/** The browser's start window: the pinned tab and a new tab; matched as a new session. */
async function browserStart(t: Background, { late = false, newTab = true } = {}): Promise<void> {
  t.browserModel.open(7, false);
  t.browserModel.addTab(7, 70, PINNED);
  t.browserModel.windows.get(7)!.tabs[0]!.pinned = true;
  if (newTab) t.browserModel.addTab(7, 71, NEW_TAB);
  t.commit.enqueue(() => {
    if (late) {
      // Brought back after the start's matching: a plain window, then the late adoption.
      t.state.sync.reconcile([], { newSession: true });
      t.state.sync.syncWindow(t.browserModel.windows.get(7)!);
      t.startDeps.adopt(['w']);
    } else {
      t.state.sync.reconcile([...t.browserModel.windows.values()], { newSession: true });
      t.commit.enqueue(() => t.actions.nextInPlaceOfBlankPages());
    }
  });
  await t.settle();
  await t.settle();
}

const node = (t: Background, id: string) => t.state.sync.tree.get(id);

describe('a window brought back with only its pinned tabs', () => {
  for (const late of [false, true]) {
    it(`tab by tab: its next tab opens in place of the new tab${late ? ', also when it came late' : ''}`, async () => {
      const t = await testBackground();
      const { created, removed } = fakeBrowser(t);
      await savedWindow(t, { nextOnClose: 'order', locked: true });

      await browserStart(t, { late });

      // One window: the saved one took it over, the pinned entry the pinned tab.
      expect(t.state.sync.tree.childrenOf(ROOT_ID)).toHaveLength(1);
      expect((node(t, 'w') as WindowNode).chromeWindowId).toBe(7);
      expect(node(t, 'p')).toMatchObject({ chromeTabId: 70, pinned: true });
      // Its next tab opened into it, and the new tab closed.
      expect(created.map((c) => [c.url, c.windowId])).toEqual([['https://example.com/a', 7]]);
      expect((node(t, 'a') as TabNode).chromeTabId).not.toBeNull();
      expect(removed).toEqual([71]);
      expect(t.state.sync.nodeOfTab(71)).toBeUndefined();
      // Opened as the start's windows open: no reading mark set, b still saved.
      expect((node(t, 'a') as TabNode).readingMark).toBeUndefined();
      expect((node(t, 'b') as TabNode).chromeTabId).toBeNull();
    });
  }

  it('the pinned tab alone, without a new tab (as the test Firefox brings it): the next tab opens, the reading mark stays', async () => {
    const t = await testBackground();
    const { created, removed } = fakeBrowser(t);
    await savedWindow(t, { nextOnClose: 'order' });

    await browserStart(t, { newTab: false });

    expect(created.map((c) => [c.url, c.windowId])).toEqual([['https://example.com/a', 7]]);
    expect(removed).toEqual([]);
    // Opened as the start's windows open, not as a step of reading.
    expect((node(t, 'a') as TabNode).chromeTabId).not.toBeNull();
    expect((node(t, 'a') as TabNode).readingMark).toBeUndefined();
  });

  it('not tab by tab: the new tab stays an open tab of the window', async () => {
    const t = await testBackground();
    const { created, removed } = fakeBrowser(t);
    await savedWindow(t, { locked: true });

    await browserStart(t);

    expect((node(t, 'w') as WindowNode).chromeWindowId).toBe(7);
    expect(created).toEqual([]);
    expect(removed).toEqual([]);
    expect(t.state.sync.nodeOfTab(71)?.parentId).toBe('w');
  });

  it('the new tab no longer a blank page by then: it stays', async () => {
    const t = await testBackground();
    const { created, removed } = fakeBrowser(t);
    await savedWindow(t, { nextOnClose: 'order' });
    // The user typed an address into it before the next tab opened.
    vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) => {
      const tab = t.browserModel.tab(id);
      if (!tab) return Promise.reject(new Error('No tab'));
      return Promise.resolve(id === 71 ? { ...tab, url: 'https://typed.example/' } : tab);
    }) as never);

    await browserStart(t);

    expect(created.map((c) => c.url)).toEqual(['https://example.com/a']);
    expect(removed).toEqual([]);
  });
});
