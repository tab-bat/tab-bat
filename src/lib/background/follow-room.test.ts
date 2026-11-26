/**
 * What a change from another device makes this browser do by itself (`mirrorRoom`), through
 * the real queue and actions (see `test-background.ts`): it is bounded, as another
 * participant chose it.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { OPEN_WARNING_DEFAULT } from '../settings';
import { ROOT_ID, type NodeId, type TabNode } from '../tree/types';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

afterEach(() => vi.restoreAllMocks());

/** The browser's tabs as the fake window model has them, with calls counted. */
function stubTabs(t: Background) {
  let nextTabId = 100;
  const created: Browser.tabs.CreateProperties[] = [];
  const updated: number[] = [];
  vi.spyOn(browser.tabs, 'create').mockImplementation(((props: Browser.tabs.CreateProperties) => {
    created.push(props);
    return Promise.resolve(t.browserModel.addTab(props.windowId!, nextTabId++, props.url!));
  }) as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) => {
    const tab = t.browserModel.tab(id);
    return tab ? Promise.resolve(tab) : Promise.reject(new Error('No tab'));
  }) as never);
  vi.spyOn(browser.tabs, 'update').mockImplementation(((id: number) => {
    updated.push(id);
    return Promise.resolve({});
  }) as never);
  vi.spyOn(browser.tabs, 'query').mockImplementation(((query: { windowId?: number }) =>
    Promise.resolve(
      (t.browserModel.windows.get(query.windowId!)?.tabs ?? []).map((tab) =>
        t.browserModel.tab(tab.id)!,
      ),
    )) as never);
  vi.spyOn(browser.tabs, 'move').mockResolvedValue([] as never);
  return { created, updated };
}

/** An open window with `count` open tabs, as the browser's events bring it. */
async function openWindow(t: Background, count: number): Promise<NodeId> {
  t.browserModel.open(1, false);
  t.events.windowCreated({ id: 1, incognito: false });
  for (let i = 0; i < count; i++) {
    t.events.tabCreated(t.browserModel.addTab(1, 10 + i, `https://example.com/open-${i}`));
  }
  await t.settle();
  return t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n) => n.type === 'window' && n.chromeWindowId === 1)!.id;
}

/** Saved tabs put into the window, as a round from elsewhere does. */
async function arrive(t: Background, windowId: NodeId, count: number): Promise<NodeId[]> {
  const ids = Array.from({ length: count }, (_, i) => `arrived-${i}`);
  t.commit.enqueue(() => {
    for (const id of ids) {
      t.state.sync.tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: null,
          url: `https://example.com/${id}`,
          title: id,
          pinned: false,
          active: false,
        },
        windowId,
      );
    }
  });
  await t.settle();
  return ids;
}

describe('what a change from elsewhere opens here', () => {
  it('a few new tabs in a window open here open here too', async () => {
    const t = await testBackground();
    const { created } = stubTabs(t);
    const w = await openWindow(t, 1);
    const ids = await arrive(t, w, 3);
    t.actions.mirrorRoom({ added: ids, navigated: [], activated: [] });
    await t.settle();
    expect(created).toHaveLength(3);
  });

  it('more than open at once without asking stay saved, said once', async () => {
    const t = await testBackground();
    const { created } = stubTabs(t);
    const w = await openWindow(t, 1);
    const ids = await arrive(t, w, OPEN_WARNING_DEFAULT + 1);
    t.actions.mirrorRoom({ added: ids, navigated: [], activated: [] });
    await t.settle();
    expect(created).toHaveLength(0);
    expect(t.logged.filter((entry) => entry.kind === 'sync-tabs-not-opened')).toEqual([
      { kind: 'sync-tabs-not-opened', data: { count: OPEN_WARNING_DEFAULT + 1 } },
    ]);
    // Saved in the window, nothing lost.
    expect(ids.every((id) => t.state.sync.tree.get(id)?.parentId === w)).toBe(true);
  });

  it('addresses changed elsewhere: as many tabs follow in one round, at most', async () => {
    const t = await testBackground();
    const { updated } = stubTabs(t);
    const w = await openWindow(t, OPEN_WARNING_DEFAULT + 5);
    const tabs = t.state.sync.tree.childrenOf(w) as TabNode[];
    t.commit.enqueue(() => {
      for (const tab of tabs)
        t.state.sync.tree.update<TabNode>(tab.id, { url: `${tab.url}/moved` });
    });
    await t.settle();
    t.actions.mirrorRoom({ added: [], navigated: tabs.map((tab) => tab.id), activated: [] });
    await t.settle();
    expect(updated).toHaveLength(OPEN_WARNING_DEFAULT);
  });

  it('a tab that just followed an address does not follow again for a while: no ping-pong', async () => {
    const t = await testBackground();
    const { updated } = stubTabs(t);
    const w = await openWindow(t, 1);
    const [tab] = t.state.sync.tree.childrenOf(w) as TabNode[];
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    /** Another device sends the tab to `path`. */
    const sentTo = async (path: string) => {
      t.commit.enqueue(() => {
        t.state.sync.tree.update<TabNode>(tab!.id, { url: `https://example.com/${path}` });
      });
      await t.settle();
      t.actions.mirrorRoom({ added: [], navigated: [tab!.id], activated: [] });
      await t.settle();
    };
    await sentTo('first');
    expect(updated).toEqual([10]);
    // Back again a moment later (the other device following this one): left as it is.
    now += 14_000;
    await sentTo('second');
    expect(updated).toEqual([10]);
    // Later, it follows again.
    now += 2_000;
    await sentTo('third');
    expect(updated).toEqual([10, 10]);
  });
});

describe('what a deletion elsewhere closes here', () => {
  function stubClosing() {
    const closedWindows: number[] = [];
    const closedTabs: number[] = [];
    vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) => {
      closedWindows.push(id);
      return Promise.resolve();
    }) as never);
    vi.spyOn(browser.tabs, 'remove').mockImplementation(((ids: number | number[]) => {
      closedTabs.push(...(Array.isArray(ids) ? ids : [ids]));
      return Promise.resolve();
    }) as never);
    return { closedWindows, closedTabs };
  }

  it('closes after a pinned backup', async () => {
    const t = await testBackground();
    stubTabs(t);
    const { closedWindows, closedTabs } = stubClosing();
    await openWindow(t, 3);
    const before = (await t.store.listBackups()).length;
    t.actions.closeDeletedElsewhere({ windows: [1], tabs: [99] });
    await t.settle();
    expect(closedWindows).toEqual([1]);
    expect(closedTabs).toEqual([99]);
    const backups = await t.store.listBackups();
    expect(backups.length).toBe(before + 1);
    expect(backups.some((info) => info.pinnedUntil !== undefined)).toBe(true);
  });

  it('more open tabs than may close at once stay open, said', async () => {
    const t = await testBackground();
    stubTabs(t);
    const { closedWindows, closedTabs } = stubClosing();
    await openWindow(t, OPEN_WARNING_DEFAULT + 1);
    t.actions.closeDeletedElsewhere({ windows: [1], tabs: [] });
    await t.settle();
    expect(closedWindows).toEqual([]);
    expect(closedTabs).toEqual([]);
    expect(t.logged.map((entry) => entry.kind)).toContain('sync-close-kept');
  });

  it('a backup that fails closes nothing', async () => {
    const errors: unknown[] = [];
    const t = await testBackground({ onError: (error) => errors.push(error) });
    stubTabs(t);
    const { closedWindows } = stubClosing();
    await openWindow(t, 2);
    vi.spyOn(t.commit, 'backup').mockRejectedValue(new Error('disk full'));
    t.actions.closeDeletedElsewhere({ windows: [1], tabs: [] });
    await t.settle();
    expect(closedWindows).toEqual([]);
  });
});
