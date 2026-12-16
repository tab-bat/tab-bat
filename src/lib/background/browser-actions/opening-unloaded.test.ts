/**
 * Opening saved windows and tabs without loading them: which tabs the browser is asked to
 * keep unloaded, Chrome's way (open, then unload) and Firefox's (open unloaded, with the
 * entry's title), the setting for windows, and the entries keeping their titles and icons.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { openLoadMarkedSetting, openLoadSetting } from '../../settings';
import { fakeStrip, type FakeStrip } from '../../test/fake-strip';
import { TreeSync } from '../../tree/sync';
import { TestTree } from '../../tree/test-tree';
import { Tree } from '../../tree/tree';
import type { TabNode, WindowNode } from '../../tree/types';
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
 * Saved window s: a, b (active when it closed), p (pinned), n (a new tab page); open window
 * w (1) with its tab o and the saved tab x. Each saved tab has its own title and icon.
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
 * The browser: windows open as window 9 with the tab 99 they are created with (the one that
 * comes to the front, loaded); tabs open into the strips and
 * unload as Chrome does it (no title, the address only pending, no icon). Firefox refuses
 * what it refuses for unloaded tabs.
 */
function browserOpens(strip: FakeStrip) {
  const createWindow = vi.spyOn(browser.windows, 'create').mockImplementation((data) => {
    const url = typeof data?.url === 'string' ? data.url : undefined;
    strip.strips.set(9, [99]);
    strip.details(99, { url, title: `Loading ${String(url)}` });
    return Promise.resolve({
      id: 9,
      incognito: false,
      tabs: [{ id: 99, windowId: 9, url, title: `Loading ${String(url)}` }],
    } as never);
  });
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
    // The window is created with b, which comes to the front; a opens to its left.
    expect(createWindow.mock.calls.map(([data]) => data?.url)).toEqual(['https://example.com/b']);
    expect(created(create)).toEqual(['https://example.com/a', 'https://example.com/p', 'new tab']);
    expect(create.mock.calls[0]![0].index).toBe(0);
    expect(strip.strips.get(9)).toEqual([100, 99, 101, 102]);
    // Tab 100 is a; b (99) is in front, p (101) is pinned, n (102) a new tab page.
    expect(discard.mock.calls).toEqual([[100]]);
    const a = t.state.sync.tree.require('a') as TabNode;
    expect(a).toMatchObject({
      chromeTabId: 100,
      discarded: true,
      title: 'Title a',
      favIconUrl: 'https://example.com/a.png',
    });
    expect(t.state.sync.tree.require('b')).toMatchObject({ chromeTabId: 99 });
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
    // The active tab is the one the window is created with; the pinned one loads too, which
    // Firefox refuses unloaded.
    expect(asked[1]).toMatchObject({ pinned: true });
    expect(asked[1]).not.toHaveProperty('discarded');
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
      ([items]) => (items as Record<string, { loads?: string }>).openingWindow!,
    );
    expect(records.length).toBeGreaterThan(0);
    expect(records.every((record) => record.loads === 'front')).toBe(true);
  });
});

describe('tabs marked "Open with the window", with only the active tab loading', () => {
  /**
   * Window s of `background()` with a, its marked tab; b was in front when it closed. `modes`:
   * what makes its tabs open one by one.
   */
  async function marked(modes: Partial<WindowNode>) {
    const t = await background();
    t.state.sync.tree.update<WindowNode>('s', modes);
    t.state.sync.tree.update<TabNode>('a', { startTab: true });
    return t;
  }
  const asleep = (t: Awaited<ReturnType<typeof marked>>) =>
    ['a', 'b', 'p', 'x'].filter((id) => (t.state.sync.tree.require(id) as TabNode).discarded);
  const isOpen = (t: Awaited<ReturnType<typeof marked>>, id: string) =>
    (t.state.sync.tree.require(id) as TabNode).chromeTabId !== null;
  /** Both browsers, each its own way of opening a tab unloaded. */
  const browsers = [
    ['Chrome', false],
    ['Firefox', true],
  ] as const;

  for (const [name, firefox] of browsers) {
    it(`${name}: they load, the others do not; with the option off they stay unloaded`, async () => {
      platform.firefox = firefox;
      await openLoadSetting.setValue('unloaded');
      // Tab by tab but not one by one: the whole window opens, b in front.
      for (const on of [true, false]) {
        await openLoadMarkedSetting.setValue(on);
        const t = await marked({ nextOnClose: 'order' });
        t.state.sync.tree.insert(
          {
            id: 'c',
            type: 'tab',
            chromeTabId: null,
            url: 'https://example.com/c',
            title: 'Title c',
            pinned: false,
            active: false,
          },
          's',
        );
        browserOpens(fakeStrip({ 9: [99] }));
        await t.actions.restore('s');
        expect(asleep(t)).toEqual(on ? [] : ['a']);
        expect(t.state.sync.tree.require('c')).toMatchObject({ discarded: true });
      }
    });

    it(`${name}: "Open without loading" goes first`, async () => {
      platform.firefox = firefox;
      const t = await marked({ nextOnClose: 'order' });
      browserOpens(fakeStrip({ 9: [99] }));
      await t.actions.restore('s', { unloaded: true });
      expect(asleep(t)).toEqual(['a']);
    });
  }

  it('one by one: the marked tab loads behind the next one, which is in front', async () => {
    await openLoadSetting.setValue('unloaded');
    const t = await marked({ locked: true, nextOnClose: 'order' });
    const { update, discard } = browserOpens(fakeStrip({ 9: [99] }));
    await t.actions.restore('s');
    expect(isOpen(t, 'a')).toBe(true);
    expect(discard).not.toHaveBeenCalled();
    const next = t.state.sync.tree.require('b') as TabNode;
    expect(update).toHaveBeenCalledWith(next.chromeTabId, { active: true });
  });

  /**
   * Window s one by one only: a (marked), b (in front when it closed), p (pinned), the new tab
   * page n, then m1 and m2 (marked) and c (not marked).
   */
  async function oneByOne(modes: Partial<WindowNode> = {}) {
    const t = await marked({ locked: true, ...modes });
    for (const id of ['m1', 'm2', 'c']) {
      t.state.sync.tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: null,
          url: `https://example.com/${id}`,
          title: `Title ${id}`,
          pinned: false,
          active: false,
          ...(id === 'c' ? {} : { startTab: true }),
        },
        's',
      );
    }
    return t;
  }
  /** The open tabs of window s in the tree's order, `~` for unloaded. */
  const openIn = (t: Awaited<ReturnType<typeof marked>>) =>
    t.state.sync.tree
      .descendantsOf('s')
      .filter((n): n is TabNode => n.type === 'tab' && n.chromeTabId !== null)
      .map((n) => `${n.id}${n.discarded ? '~' : ''}`);

  for (const [name, firefox] of browsers) {
    // Nothing but start tabs and the next tab opens, so with the option on all of them load.
    for (const [what, on, asked, want] of [
      ['the option on: its marked tabs load', true, undefined, ['a', 'b', 'p', 'm1', 'm2']],
      ['the option off: they stay unloaded', false, undefined, ['a~', 'b', 'p', 'm1~', 'm2~']],
      ['asked not to load: they stay unloaded', true, true, ['a~', 'b', 'p', 'm1~', 'm2~']],
      ['asked to load all: they load', false, false, ['a', 'b', 'p', 'm1', 'm2']],
    ] as const) {
      it(`${name}, one by one and tab by tab, ${what}`, async () => {
        platform.firefox = firefox;
        await openLoadSetting.setValue('unloaded');
        await openLoadMarkedSetting.setValue(on);
        const t = await oneByOne({ nextOnClose: 'order' });
        browserOpens(fakeStrip({ 9: [99] }));
        await t.actions.restore('s', { unloaded: asked });
        expect(openIn(t)).toEqual(want);
      });
    }

    it(`${name}, one by one, put back as it was: marked tabs load, the others do not`, async () => {
      platform.firefox = firefox;
      await openLoadSetting.setValue('unloaded');
      const asItWas = { open: new Set(['a', 'b', 'm1', 'c']), front: new Set(['b']) };
      for (const [on, want] of [
        [true, ['a', 'b', 'm1', 'c~']],
        [false, ['a~', 'b', 'm1~', 'c~']],
      ] as const) {
        await openLoadMarkedSetting.setValue(on);
        const t = await oneByOne();
        browserOpens(fakeStrip({ 9: [99] }));
        await t.actions.restore('s', { asItWas });
        expect(openIn(t)).toEqual(want);
      }
    });

    it(`${name}, the rest of an open window: asked not to load, or to load all`, async () => {
      platform.firefox = firefox;
      for (const [asked, setting] of [
        [true, 'load'],
        [false, 'unloaded'],
      ] as const) {
        await openLoadSetting.setValue(setting);
        await openLoadMarkedSetting.setValue(asked);
        const t = await marked({});
        t.state.sync.tree.update<WindowNode>('w', { nextOnClose: 'order' });
        t.state.sync.tree.update<TabNode>('x', { startTab: true });
        browserOpens(fakeStrip({ 1: [1], 9: [99] }));
        await t.actions.openAllTabs('w', { unloaded: asked });
        expect(isOpen(t, 'x')).toBe(true);
        expect(asleep(t)).toEqual(asked ? ['x'] : []);
      }
    });
  }

  it('in a window with neither mode the mark changes nothing', async () => {
    await openLoadSetting.setValue('unloaded');
    const t = await marked({});
    browserOpens(fakeStrip({ 9: [99] }));
    await t.actions.restore('s');
    expect(asleep(t)).toEqual(['a']);
  });

  it('the rest of an open window: the same', async () => {
    await openLoadSetting.setValue('unloaded');
    const t = await marked({});
    t.state.sync.tree.update<WindowNode>('w', { nextOnClose: 'order' });
    t.state.sync.tree.update<TabNode>('x', { startTab: true });
    browserOpens(fakeStrip({ 1: [1], 9: [99] }));
    await t.actions.openAllTabs('w');
    expect(isOpen(t, 'x')).toBe(true);
    expect(asleep(t)).toEqual([]);
  });

  it('a stop on the way: it goes on as it began, asked for or by the settings', async () => {
    for (const [asked, want] of [
      [undefined, []],
      [true, ['a']],
    ] as const) {
      await openLoadSetting.setValue('unloaded');
      const t = await marked({ nextOnClose: 'order' });
      browserOpens(fakeStrip({ 9: [99] }));
      const set = vi.spyOn(browser.storage.session, 'set');
      await t.actions.restore('s', { unloaded: asked });
      const record = set.mock.calls
        .map(([items]) => items as Record<string, { tabs: string[] }>)
        .findLast((items) => 'openingWindow' in items)!;
      record.openingWindow!.tabs = ['p', 'a', 'b', 'n'];
      set.mockRestore();
      // The first background forgets its record once saved; the second gets it back below.
      await t.settle();

      // As the background finds it after a stop right after the browser made the window. The
      // settings changed meanwhile: they do not count for an opening that has begun.
      await openLoadSetting.setValue('load');
      const again = await marked({ nextOnClose: 'order' });
      // Of the tabs still to open the first comes to the front: p here, so that a does not.
      again.state.sync.tree.move('p', 's', 0);
      again.state.sync.tree.insert(
        { id: 'nw', type: 'window', chromeWindowId: 9, createdAt: 0 },
        'root',
      );
      again.state.sync.tree.insert(
        {
          id: 'first',
          type: 'tab',
          chromeTabId: 99,
          url: 'https://example.com/b',
          title: 'b',
          pinned: false,
          active: true,
        },
        'nw',
      );
      // Built anew from the stored tree, as on waking.
      again.state.sync = new TreeSync(
        Tree.fromNodes(again.state.sync.tree.all()),
        again.lists.treeOptions(),
      );
      browserOpens(fakeStrip({ 9: [99] }));
      await browser.storage.session.set(record);
      await again.actions.resumeOpening([]);
      expect(isOpen(again, 'a')).toBe(true);
      expect(asleep(again)).toEqual(want);
    }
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
    // a, b (in front, the window's own tab), p (pinned), n (new tab page), c, d: a, c and d
    // unload, after all opened.
    expect(late.events).toEqual([
      'create 100',
      'create 101',
      'create 102',
      'create 103',
      'create 104',
      'discard 100',
      'discard 103',
      'discard 104',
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
    expect(tabs.map((n) => n.id)).toEqual(['a', 'b', 'p', 'n']);
    expect(t.state.sync.nodeOfTab(1100)?.id).toBe('a');
  });
});
