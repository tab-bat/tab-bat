/**
 * The browser's tab strips for tests of the browser actions: `tabs.get`, `tabs.query` and
 * `tabs.move` answer from a small model of windows and their tabs, as Chrome does (several
 * tabs moved at once go one after another, each to the index plus its place).
 */
import { vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';

export interface FakeStrip {
  /** The tab ids of each window, in the strip's order. */
  strips: Map<number, number[]>;
  /** Every `tabs.move` call, as made. */
  moves: { ids: number | number[]; index: number; windowId?: number }[];
  /** Makes `tabs.move` fail with this message for the given tab (or for all with `true`). */
  refuseMove(tabId: number | true, message: string, times?: number): void;
  /** Adds what a tab carries besides its place (an address, a group, a split view). */
  details(tabId: number, details: Partial<Browser.tabs.Tab>): void;
}

export function fakeStrip(windows: Record<number, number[]>): FakeStrip {
  const strips = new Map(Object.entries(windows).map(([id, tabs]) => [Number(id), [...tabs]]));
  const extra = new Map<number, Partial<Browser.tabs.Tab>>();
  const moves: FakeStrip['moves'] = [];
  const refusals: { tabId: number | true; message: string; times: number }[] = [];
  const where = (tabId: number) => {
    for (const [windowId, tabs] of strips) {
      const index = tabs.indexOf(tabId);
      if (index >= 0) return { windowId, index };
    }
    return undefined;
  };
  const tab = (tabId: number): Browser.tabs.Tab | undefined => {
    const at = where(tabId);
    if (!at) return undefined;
    return {
      id: tabId,
      windowId: at.windowId,
      index: at.index,
      active: false,
      pinned: false,
      highlighted: false,
      incognito: false,
      discarded: false,
      autoDiscardable: true,
      frozen: false,
      groupId: -1,
      selected: false,
      ...extra.get(tabId),
    } as Browser.tabs.Tab;
  };
  vi.spyOn(browser.tabs, 'get').mockImplementation((tabId: number) => {
    const found = tab(tabId);
    return found ? Promise.resolve(found) : Promise.reject(new Error(`No tab with id: ${tabId}`));
  });
  vi.spyOn(browser.tabs, 'query').mockImplementation((query: Browser.tabs.QueryInfo) =>
    Promise.resolve(
      [...strips.entries()]
        .filter(([windowId]) => query.windowId === undefined || query.windowId === windowId)
        .flatMap(([, tabs]) => tabs.map((id) => tab(id)!)),
    ),
  );
  vi.spyOn(browser.tabs, 'move').mockImplementation(((
    ids: number | number[],
    { index, windowId }: { index: number; windowId?: number },
  ) => {
    moves.push({ ids, index, ...(windowId !== undefined ? { windowId } : {}) });
    const list = Array.isArray(ids) ? ids : [ids];
    const refusal = refusals.find(
      (r) => r.times > 0 && (r.tabId === true || list.includes(r.tabId)),
    );
    if (refusal) {
      refusal.times--;
      return Promise.reject(new Error(refusal.message));
    }
    list.forEach((id, i) => {
      const from = where(id);
      if (!from) return;
      strips.get(from.windowId)!.splice(from.index, 1);
      const into = strips.get(windowId ?? from.windowId) ?? [];
      strips.set(windowId ?? from.windowId, into);
      into.splice(index < 0 ? into.length : index + i, 0, id);
    });
    return Promise.resolve(list.map((id) => tab(id)!));
  }) as unknown as typeof browser.tabs.move);
  return {
    strips,
    moves,
    refuseMove: (tabId, message, times = Infinity) => refusals.push({ tabId, message, times }),
    details: (tabId, details) => extra.set(tabId, { ...extra.get(tabId), ...details }),
  };
}
