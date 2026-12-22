import { expect, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { ROOT_ID, type ListId, type NodeId } from '../tree/types';
import type { TestBackground } from './test-background';

/**
 * The browser's windows and tabs as moving, closing and opening use them: `tabs.move` moves
 * them in the model too. `removed` notes, for each tab closed, whether its entry was saved
 * (no browser id any more) at that moment.
 */
export function fakeChrome(t: TestBackground) {
  let nextTabId = 100;
  let nextWindowId = 50;
  let nextGroupId = 900;
  const removed: { id: number; savedFirst: boolean }[] = [];
  const moves: number[] = [];
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  vi.spyOn(browser.runtime, 'getPlatformInfo').mockResolvedValue({ os: 'linux' } as never);
  vi.spyOn(browser.tabGroups, 'query').mockImplementation(((query: { windowId?: number }) =>
    Promise.resolve(
      [...t.browserModel.windows.values()]
        .filter((window) => query.windowId === undefined || query.windowId === window.id)
        .flatMap((window) => (window.groups ?? []).map((g) => ({ ...g, windowId: window.id }))),
    )) as never);
  vi.spyOn(browser.tabGroups, 'update').mockImplementation(((id: number, props: object) => {
    for (const window of t.browserModel.windows.values()) {
      window.groups = window.groups?.map((g) => (g.id === id ? { ...g, ...props } : g));
    }
    return Promise.resolve({});
  }) as never);
  vi.spyOn(browser.tabs, 'group').mockImplementation(((options: Browser.tabs.GroupOptions) => {
    const id = options.groupId ?? nextGroupId++;
    const tabIds = [options.tabIds].flat();
    if (tabIds.some((one) => !t.browserModel.tab(one))) return Promise.reject(new Error('No tab'));
    const groups = [...t.browserModel.windows.values()].flatMap((window) => window.groups ?? []);
    if (options.groupId !== undefined && !groups.some((one) => one.id === options.groupId)) {
      return Promise.reject(new Error('No group'));
    }
    // As Chrome does it: tabs of another window move into the group's.
    const to =
      options.createProperties?.windowId ??
      [...t.browserModel.windows.values()].find((w) => w.groups?.some((g) => g.id === id))?.id;
    for (const one of tabIds) {
      const tab = t.browserModel.tab(one)!;
      if (to === undefined || tab.windowId === to) continue;
      t.browserModel.removeTab(one);
      t.browserModel.addTab(to, one, tab.url!);
    }
    for (const window of t.browserModel.windows.values()) {
      const inside = window.tabs.filter((tab) => tabIds.includes(tab.id));
      for (const tab of inside) tab.groupId = id;
      if (inside.length > 0 && !window.groups?.some((g) => g.id === id)) {
        window.groups = [
          ...(window.groups ?? []),
          { id, title: '', color: 'grey', collapsed: false },
        ];
      }
      // A tab group goes with its last tab, also when that went to another group.
      window.groups = window.groups?.filter((g) => window.tabs.some((tab) => tab.groupId === g.id));
    }
    return Promise.resolve(id);
  }) as never);
  vi.spyOn(browser.tabs, 'ungroup').mockImplementation(((ids: number | number[]) => {
    for (const window of t.browserModel.windows.values()) {
      for (const tab of window.tabs) if ([ids].flat().includes(tab.id)) delete tab.groupId;
      window.groups = window.groups?.filter((g) => window.tabs.some((tab) => tab.groupId === g.id));
    }
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.windows, 'create').mockImplementation(((data?: Browser.windows.CreateData) => {
    if (data?.tabId !== undefined && !t.browserModel.tab(data.tabId)) {
      return Promise.reject(new Error('No tab'));
    }
    const id = nextWindowId++;
    // A window made for a tab is of the tab's kind.
    const source = [...t.browserModel.windows.values()].find((window) =>
      window.tabs.some((tab) => tab.id === data?.tabId),
    );
    const incognito = Boolean(data?.incognito ?? source?.incognito);
    t.browserModel.open(id, incognito);
    let tab: Browser.tabs.Tab;
    if (data?.tabId !== undefined) {
      const moved = t.browserModel.tab(data.tabId)!;
      t.browserModel.removeTab(data.tabId);
      tab = t.browserModel.addTab(id, data.tabId, moved.url!);
    } else {
      tab = t.browserModel.addTab(id, nextTabId++, [data?.url].flat()[0] ?? 'chrome://newtab/');
    }
    return Promise.resolve({ id, incognito, tabs: [tab] });
  }) as never);
  vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) => {
    t.browserModel.windows.delete(id);
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.windows, 'get').mockImplementation(((id: number) => {
    const window = t.browserModel.windows.get(id);
    return window
      ? Promise.resolve({ id, incognito: Boolean(window.incognito) })
      : Promise.reject(new Error('No window'));
  }) as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'create').mockImplementation(((props: Browser.tabs.CreateProperties) => {
    const tab = t.browserModel.addTab(
      props.windowId!,
      nextTabId++,
      props.url ?? 'chrome://newtab/',
    );
    if (props.index !== undefined) {
      const strip = t.browserModel.windows.get(props.windowId!)!.tabs;
      strip.splice(props.index, 0, strip.pop()!);
    }
    return Promise.resolve(tab);
  }) as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((ids: number | number[]) => {
    for (const id of [ids].flat()) {
      const node = t.state.sync.nodeOfTab(id);
      removed.push({ id, savedFirst: node === undefined });
      t.browserModel.removeTab(id);
    }
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.tabs, 'update').mockImplementation(((
    id: number,
    { pinned }: Browser.tabs.UpdateProperties,
  ) => {
    for (const window of t.browserModel.windows.values()) {
      const tab = window.tabs.find((one) => one.id === id);
      if (tab && pinned !== undefined) tab.pinned = pinned;
    }
    return Promise.resolve({});
  }) as never);
  vi.spyOn(browser.tabs, 'move').mockImplementation(((
    ids: number | number[],
    props: { windowId?: number; index: number },
  ) => {
    [ids].flat().forEach((id, i) => {
      const tab = t.browserModel.tab(id)!;
      const windowId = props.windowId ?? tab.windowId;
      const from = t.browserModel.windows.get(tab.windowId)!;
      const groups = from.groups;
      const alone = !from.tabs.some((one) => one.id !== id && one.groupId === tab.groupId);
      t.browserModel.removeTab(id);
      t.browserModel.addTab(windowId, id, tab.url!);
      // At the index asked (-1: the end), as the browser puts it.
      const strip = t.browserModel.windows.get(windowId)!.tabs;
      const moved = strip.pop()!;
      const at = props.index < 0 ? strip.length : props.index + i;
      strip.splice(at, 0, moved);
      // Within its window a tab keeps its group, unless it leaves the group's place.
      const beside = [strip[at - 1], strip[at + 1]].some((one) => one?.groupId === tab.groupId);
      if (windowId === tab.windowId && (tab.groupId ?? -1) !== -1 && (alone || beside)) {
        moved.groupId = tab.groupId;
        from.groups = groups;
      }
    });
    moves.push(...[ids].flat());
    return Promise.resolve([]);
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
  return { removed, moves };
}

/** An open window with tabs (ids windowId * 10 + 1 …), as the browser's events bring it. */
export async function openWindow(
  t: TestBackground,
  windowId: number,
  { incognito = false, list, tabs = 2 }: { incognito?: boolean; list?: ListId; tabs?: number } = {},
): Promise<{ window: NodeId; tabs: NodeId[] }> {
  t.browserModel.open(windowId, incognito);
  t.events.windowCreated({ id: windowId, incognito });
  for (let n = 1; n <= tabs; n++) {
    const tabId = windowId * 10 + n;
    t.events.tabCreated(t.browserModel.addTab(windowId, tabId, `https://example.com/${tabId}`));
  }
  await t.settle();
  const window = t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n) => n.type === 'window' && n.chromeWindowId === windowId)!.id;
  if (list !== undefined) {
    t.commit.enqueue(() => {
      // Put there as the user's own move would be.
      t.commit.allowCrossing('user-move');
      t.state.sync.tree.update(window, { listId: list });
    });
    await t.settle();
    expect(t.state.sync.tree.get(window)?.listId).toBe(list);
  }
  return { window, tabs: t.state.sync.tree.childrenOf(window).map((n) => n.id) };
}

/** As browsers do: a window its last tab left closes, and its event comes at once. */
export function closesEmptied(t: TestBackground): void {
  const sweep = () => {
    for (const [id, window] of [...t.browserModel.windows]) {
      if (window.tabs.length > 0) continue;
      t.browserModel.windows.delete(id);
      t.events.windowRemoved(id);
    }
  };
  for (const [on, name] of [
    [browser.tabs, 'move'],
    [browser.tabs, 'remove'],
    [browser.windows, 'create'],
  ] as const) {
    const mock = vi.mocked((on as unknown as Record<string, () => Promise<unknown>>)[name]!);
    const real = mock.getMockImplementation()!;
    mock.mockImplementation(async (...args) => {
      const answer = await real(...args);
      sweep();
      return answer;
    });
  }
}
