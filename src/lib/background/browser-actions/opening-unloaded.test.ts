/**
 * Opening saved windows and tabs without loading them: which tabs the browser is asked to
 * keep unloaded, Chrome's way (open, then unload) and Firefox's (open unloaded, with the
 * entry's title), the setting for windows, and the entries keeping their titles and icons.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { openLoadSetting } from '../../settings';
import { fakeStrip, type FakeStrip } from '../../test/fake-strip';
import { TreeSync } from '../../tree/sync';
import { TestTree } from '../../tree/test-tree';
import { Tree } from '../../tree/tree';
import type { TabNode } from '../../tree/types';
import { testBackground } from '../test-background';

/** Which browser the background is built for (a build-time constant in the extension). */
const platform = vi.hoisted(() => ({ firefox: false }));
vi.mock('../../platform', async (original) => ({
  ...(await original<typeof import('../../platform')>()),
  get isFirefox() {
    return platform.firefox;
  },
}));

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
  platform.firefox = false;
  vi.spyOn(browser.system.display, 'getInfo').mockResolvedValue([] as never);
  vi.spyOn(browser.tabGroups, 'query').mockResolvedValue([] as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.windows, 'get').mockImplementation((id: number) =>
    Promise.resolve({ id, incognito: false } as Browser.windows.Window),
  );
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

/**
 * Saved window s: f, a, b (active when it closed), p (pinned), n (a new tab page); open
 * window w (1) with its tab o and the saved tab x. Each saved tab has its own title and icon.
 * The window is created with f, its first tab, which loads (see `createWithFirstTab`).
 */
async function background() {
  const t = await testBackground();
  const tree = new TestTree();
  const look = (id: string) => ({
    url: `https://example.com/${id}`,
    title: `Title ${id}`,
    favIconUrl: `https://example.com/${id}.png`,
  });
  tree.window('s');
  tree.tab('f', 's', look('f'));
  tree.tab('a', 's', look('a'));
  tree.tab('b', 's', { ...look('b'), active: true });
  tree.tab('p', 's', { ...look('p'), pinned: true });
  tree.tab('n', 's', { url: 'chrome://newtab/', title: 'New Tab' });
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('o', 'w', { chromeTabId: 1, active: true });
  tree.tab('x', 'w', look('x'));
  t.state.sync = new TreeSync(Tree.fromNodes(tree.nodes.values()), t.lists.treeOptions());
  return t;
}

/**
 * The browser: windows open as window 9 with the tab 99 they are created with (loaded, as
 * `windows.create` opens it); tabs open into the strips and
 * unload as Chrome does it (no title, the address only pending, no icon). Firefox refuses
 * what it refuses for unloaded tabs.
 */
function browserOpens(strip: FakeStrip) {
  const createWindow = vi.spyOn(browser.windows, 'create').mockImplementation((data) =>
    Promise.resolve({
      id: 9,
      incognito: false,
      tabs: [{ id: 99, windowId: 9, url: data?.url, title: `Loading ${String(data?.url)}` }],
    } as never),
  );
  const update = vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'remove').mockResolvedValue(undefined);
  let next = 100;
  const create = vi.spyOn(browser.tabs, 'create').mockImplementation((properties) => {
    const asleep = properties as { discarded?: boolean; title?: string };
    if (asleep.discarded && (properties.pinned || !/^https?:/.test(properties.url ?? ''))) {
      return Promise.reject(new Error('Cannot create a discarded tab'));
    }
    const id = next++;
    const tabs = strip.strips.get(properties.windowId!) ?? [];
    strip.strips.set(properties.windowId!, tabs);
    tabs.splice(properties.index ?? tabs.length, 0, id);
    strip.details(
      id,
      asleep.discarded
        ? { url: properties.url, title: asleep.title ?? '', discarded: true }
        : { url: properties.url, title: `Loading ${properties.url ?? ''}` },
    );
    return browser.tabs.get(id);
  });
  const discard = vi.spyOn(browser.tabs, 'discard').mockImplementation(((id: number) => {
    strip.details(id, { url: '', title: '', discarded: true });
    return browser.tabs.get(id).then((tab) => ({
      ...tab,
      pendingUrl: create.mock.calls[id - 100]?.[0].url,
    }));
  }) as never);
  return { create, createWindow, discard, update };
}

/** The tabs created, as `url (unloaded)`. */
const created = (create: ReturnType<typeof browserOpens>['create']) =>
  create.mock.calls.map(([p]) => p.url ?? 'new tab');

describe('a saved window opened without loading', () => {
  it('Chrome: every tab but the active one, a pinned one and a new tab page is unloaded', async () => {
    const t = await background();
    const strip = fakeStrip({ 9: [99] });
    const { create, createWindow, discard } = browserOpens(strip);
    await t.actions.restore('s', { unloaded: true });
    // The first tab: the window is created with it, and it loads.
    expect(createWindow.mock.calls.map(([data]) => data?.url)).toEqual(['https://example.com/f']);
    expect(t.state.sync.tree.require('f')).toMatchObject({ chromeTabId: 99 });
    expect((t.state.sync.tree.require('f') as TabNode).discarded).toBeUndefined();
    expect(created(create)).toEqual([
      'https://example.com/a',
      'https://example.com/b',
      'https://example.com/p',
      'new tab',
    ]);
    // Tab 100 is a; b (101) comes to the front, p (102) is pinned, n (103) a new tab page.
    expect(discard.mock.calls).toEqual([[100]]);
    const a = t.state.sync.tree.require('a') as TabNode;
    expect(a).toMatchObject({
      chromeTabId: 100,
      discarded: true,
      title: 'Title a',
      favIconUrl: 'https://example.com/a.png',
    });
    expect(t.state.sync.tree.require('b')).toMatchObject({ chromeTabId: 101 });
    expect((t.state.sync.tree.require('b') as TabNode).discarded).toBeUndefined();
  });

  it('Firefox: opened unloaded at once, with the title of the entry', async () => {
    platform.firefox = true;
    const t = await background();
    const { create, discard } = browserOpens(fakeStrip({ 9: [99] }));
    await t.actions.restore('s', { unloaded: true });
    expect(discard).not.toHaveBeenCalled();
    const asked = create.mock.calls.map(([p]) => p as { discarded?: boolean; title?: string });
    expect(asked[0]).toMatchObject({ discarded: true, title: 'Title a', active: false });
    // The active tab loads; so does the pinned one, which Firefox refuses unloaded.
    expect(asked[1]).not.toHaveProperty('discarded');
    expect(asked[2]).toMatchObject({ pinned: true });
    expect(asked[2]).not.toHaveProperty('discarded');
    expect(t.state.sync.tree.require('a')).toMatchObject({
      discarded: true,
      title: 'Title a',
      favIconUrl: 'https://example.com/a.png',
    });
  });

  it('Firefox refuses to open one unloaded: it loads instead', async () => {
    platform.firefox = true;
    const t = await background();
    const { create } = browserOpens(fakeStrip({ 9: [99] }));
    const plain = create.getMockImplementation()!;
    create.mockImplementation((properties) =>
      (properties as { discarded?: boolean }).discarded
        ? Promise.reject(new Error('refused'))
        : (plain as (p: Browser.tabs.CreateProperties) => Promise<Browser.tabs.Tab>)(properties),
    );
    await t.actions.restore('s', { unloaded: true });
    expect(t.state.sync.tree.require('a')).toMatchObject({ chromeTabId: 100 });
    expect((t.state.sync.tree.require('a') as TabNode).discarded).toBeUndefined();
  });

  it('follows the setting when the request does not say, and the request over it', async () => {
    await openLoadSetting.setValue('unloaded');
    const t = await background();
    const { discard } = browserOpens(fakeStrip({ 9: [99] }));
    await t.actions.restore('s');
    expect(discard.mock.calls).toEqual([[100]]);

    const again = await background();
    const second = browserOpens(fakeStrip({ 9: [99] }));
    second.discard.mockClear();
    await again.actions.restore('s', { unloaded: false });
    expect(second.discard).not.toHaveBeenCalled();
  });

  it('is remembered as such while it opens, for a stop on the way', async () => {
    const t = await background();
    browserOpens(fakeStrip({ 9: [99] }));
    const set = vi.spyOn(browser.storage.session, 'set');
    await t.actions.restore('s', { unloaded: true });
    const records = set.mock.calls.map(
      ([items]) => (items as Record<string, { unloaded?: boolean }>).openingWindow!,
    );
    expect(records.length).toBeGreaterThan(0);
    expect(records.every((record) => record.unloaded === true)).toBe(true);
  });
});

describe('saved tabs opened without loading', () => {
  it('a tab of an open window stays behind the active one, unloaded', async () => {
    const t = await background();
    const { discard, update } = browserOpens(fakeStrip({ 1: [1], 9: [99] }));
    await t.actions.restore('x', { unloaded: true });
    expect(discard.mock.calls).toEqual([[100]]);
    expect(update).not.toHaveBeenCalledWith(100, { active: true });
    expect(t.state.sync.tree.require('x')).toMatchObject({ discarded: true, title: 'Title x' });
  });

  it('a tab opened plainly loads and comes to the front, whatever the setting', async () => {
    await openLoadSetting.setValue('unloaded');
    const t = await background();
    const { discard, update } = browserOpens(fakeStrip({ 1: [1], 9: [99] }));
    await t.actions.restore('x');
    expect(discard).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith(100, { active: true });
  });

  it('the rest of an open window: each unloaded, as the setting says', async () => {
    await openLoadSetting.setValue('unloaded');
    const t = await background();
    const { discard } = browserOpens(fakeStrip({ 1: [1], 9: [99] }));
    await t.actions.openAllTabs('w');
    expect(discard.mock.calls).toEqual([[100]]);
  });

  it('a saved group of an open window: its tabs unloaded when asked, loaded otherwise', async () => {
    for (const unloaded of [true, undefined]) {
      const t = await background();
      const tree = t.state.sync.tree;
      tree.insert(
        { id: 'g', type: 'group', title: 'G', color: 'blue', collapsed: false } as never,
        'w',
      );
      for (const id of ['g1', 'g2']) {
        tree.insert(
          {
            id,
            type: 'tab',
            chromeTabId: null,
            url: `https://example.com/${id}`,
            title: id,
          } as never,
          'g',
        );
      }
      vi.spyOn(browser.tabs, 'group').mockResolvedValue(5 as never);
      vi.spyOn(browser.tabGroups, 'update').mockResolvedValue({} as never);
      const { discard } = browserOpens(fakeStrip({ 1: [1], 9: [99] }));
      discard.mockClear();
      await t.actions.restore('g', { unloaded });
      expect(discard.mock.calls).toEqual(unloaded ? [[100], [101]] : []);
    }
  });

  /**
   * Chrome as it is: a new tab has no address at first, only a pending one; the addresses come
   * on the given look at the tabs (never without one). Logs what happens, in order.
   */
  function addressesLate(
    strip: FakeStrip,
    create: ReturnType<typeof browserOpens>['create'],
    comesAt?: number,
  ) {
    const events: string[] = [];
    const plain = create.getMockImplementation() as (
      p: Browser.tabs.CreateProperties,
    ) => Promise<Browser.tabs.Tab>;
    const pending = new Map<number, string>();
    create.mockImplementation(async (properties) => {
      const tab = await plain(properties);
      events.push(`create ${tab.id}`);
      if (/^https?:/.test(properties.url ?? '')) {
        pending.set(tab.id!, properties.url!);
        strip.details(tab.id!, { url: '', pendingUrl: properties.url });
        return { ...tab, url: '', pendingUrl: properties.url };
      }
      return tab;
    });
    const query = vi.mocked(browser.tabs.query).getMockImplementation() as (
      q: Browser.tabs.QueryInfo,
    ) => Promise<Browser.tabs.Tab[]>;
    let looks = 0;
    vi.spyOn(browser.tabs, 'query').mockImplementation((q: Browser.tabs.QueryInfo) => {
      if (Object.keys(q).length === 0 && ++looks === comesAt) {
        for (const [id, url] of pending) strip.details(id, { url });
      }
      return query(q);
    });
    const discard = vi.mocked(browser.tabs.discard);
    const unload = discard.getMockImplementation() as (id: number) => Promise<Browser.tabs.Tab>;
    discard.mockImplementation(((id: number) => {
      events.push(`discard ${id}`);
      return unload(id);
    }) as never);
    return { events, looks: () => looks };
  }

  it('Chrome: all tabs open first, then they wait together and each unloads once its address is known', async () => {
    const t = await background();
    for (const id of ['c', 'd']) {
      t.state.sync.tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: null,
          url: `https://example.com/${id}`,
          title: `Title ${id}`,
        } as never,
        's',
      );
    }
    const strip = fakeStrip({ 9: [99] });
    const { create, discard } = browserOpens(strip);
    discard.mockClear();
    const late = addressesLate(strip, create, 3);
    await t.actions.restore('s', { unloaded: true });
    // a, b (in front), p (pinned), n (new tab page), c, d: a, c and d unload, after all opened.
    expect(late.events).toEqual([
      'create 100',
      'create 101',
      'create 102',
      'create 103',
      'create 104',
      'create 105',
      'discard 100',
      'discard 104',
      'discard 105',
    ]);
    // One wait for all of them: three looks, not three for each tab.
    expect(late.looks()).toBe(3);
    for (const id of ['a', 'c', 'd']) {
      expect(t.state.sync.tree.require(id)).toMatchObject({
        discarded: true,
        title: `Title ${id}`,
      });
    }
  });

  it('Chrome: a tab whose address does not come in time loads, and loses the mark', async () => {
    const t = await background();
    const strip = fakeStrip({ 1: [1], 9: [99] });
    const { create, discard } = browserOpens(strip);
    discard.mockClear();
    addressesLate(strip, create);
    // Time runs fast: a second for each look at the clock.
    const start = Date.now();
    let clock = 0;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => start + (clock += 1000));
    await t.actions.restore('x', { unloaded: true });
    now.mockRestore();
    expect(discard).not.toHaveBeenCalled();
    const x = t.state.sync.tree.require('x') as TabNode;
    expect(x).toMatchObject({ chromeTabId: 100, url: 'https://example.com/x' });
    expect(x.discarded).toBeUndefined();
  });

  it('Chrome refuses to unload it: it loads, as if opened normally', async () => {
    const t = await background();
    const { discard } = browserOpens(fakeStrip({ 1: [1], 9: [99] }));
    discard.mockRejectedValue(new Error('refused'));
    await t.actions.restore('x', { unloaded: true });
    expect(t.state.sync.tree.require('x')).toMatchObject({ chromeTabId: 100 });
  });

  it('Chrome unloads it by replacing it with a new id: the entry follows, nothing twice', async () => {
    const t = await background();
    const strip = fakeStrip({ 9: [99] });
    const { discard } = browserOpens(strip);
    // Chrome 158 gives the unloaded tab a new id (and says so with `onReplaced` later).
    discard.mockImplementation(((id: number) => {
      const tabs = strip.strips.get(9)!;
      tabs.splice(tabs.indexOf(id), 1, id + 1000);
      strip.details(id + 1000, {
        url: 'https://example.com/a',
        title: '',
        discarded: true,
      });
      return browser.tabs.get(id + 1000);
    }) as never);
    await t.actions.restore('s', { unloaded: true });
    expect(t.state.sync.tree.require('a')).toMatchObject({ chromeTabId: 1100, discarded: true });
    expect(t.state.sync.nodeOfTab(100)).toBeUndefined();
    // The browser's events about it come after, in either order: they add nothing.
    const replaced = await browser.tabs.get(1100);
    t.events.tabUpdated(1100, { discarded: true }, replaced);
    t.events.tabReplaced(1100, 100);
    await t.settle();
    const tabs = t.state.sync.tree
      .descendantsOf(t.state.sync.tree.require('a').parentId!)
      .filter((n): n is TabNode => n.type === 'tab');
    expect(tabs.map((n) => n.id)).toEqual(['f', 'a', 'b', 'p', 'n']);
    expect(t.state.sync.nodeOfTab(1100)?.id).toBe('a');
  });
});
