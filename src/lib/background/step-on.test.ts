/**
 * The two buttons of the popup in a window worked tab by tab (`step-on`), through the real queue
 * and handlers against a fake browser: the next tab opens beside the current one, takes the
 * reading mark, and then the current one closes and stays saved, or stays open. One step to undo,
 * the window never without a tab, and nothing lost by a stop in between.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { t as texts } from '../i18n';
import type { ListInfo } from '../tree/lists';
import { listId } from '../tree/test-tree';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  type ListId,
  type NodeId,
  type TabNode,
  type WindowNode,
} from '../tree/types';
import { testBackground } from './test-background';
import { closesEmptied, fakeChrome, openWindow } from './test-chrome';

type Background = Awaited<ReturnType<typeof testBackground>>;

const VAULT = listId('vault');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, archiveSize: 50 },
];

const NEXT = ['next-1', 'next-2', 'next-3'];

const tab = (t: Background, id: NodeId) => t.state.sync.tree.get(id) as TabNode | undefined;
const isOpen = (t: Background, id: NodeId) => (tab(t, id)?.chromeTabId ?? null) !== null;
const marked = (t: Background, window: NodeId) =>
  t.state.sync.tree
    .descendantsOf(window)
    .flatMap((n) => ((n as TabNode).readingMark ? [n.id] : []));
const notices = (t: Background) => t.views.flatMap((m) => (m.type === 'notice' ? [m.message] : []));
const strip = (t: Background, windowId: number) =>
  t.browserModel.windows.get(windowId)?.tabs.map((one) => one.id);

/** Window 1 worked tab by tab with `tabs` open tabs, the first read, then three saved ones. */
async function reading({
  tabs = 1,
  list,
  incognito,
  mode = 'order',
}: { tabs?: number; list?: ListId; incognito?: boolean; mode?: 'order' | 'random' } = {}) {
  const t = await testBackground({ lists: LISTS });
  const w = await openWindow(t, 1, { tabs, list, incognito });
  const fake = fakeChrome(t);
  closesEmptied(t);
  t.commit.enqueue(() => {
    const { tree } = t.state.sync;
    for (const id of NEXT) {
      const url = `https://example.com/${id}`;
      const saved = { chromeTabId: null, pinned: false, active: false } as const;
      tree.insert({ id, type: 'tab', url, title: id, ...saved }, w.window);
    }
    tree.update<WindowNode>(w.window, { nextOnClose: mode });
    tree.update<TabNode>(w.tabs[0]!, { readingMark: true });
  });
  await t.settle();
  const press = (close: boolean, next?: NodeId, nodeId = w.tabs[0]!) =>
    t.fromView({ type: 'step-on', nodeId, close, ...(next ? { next } : {}) });
  return { t, ...w, current: w.tabs[0]!, fake, press };
}

afterEach(() => vi.restoreAllMocks());

describe('"Close and keep, open the next"', () => {
  it('opens the next first, then closes the current one, which stays saved and unmarked', async () => {
    const { t, window, current, press } = await reading();
    await press(true, 'next-1');
    expect(isOpen(t, 'next-1')).toBe(true);
    expect(isOpen(t, current)).toBe(false);
    expect(marked(t, window)).toEqual(['next-1']);
    // The window the last tab leaves would have closed.
    expect(strip(t, 1)).toHaveLength(1);
    expect(t.state.sync.tree.get(window)).toMatchObject({ chromeWindowId: 1 });
    expect(t.commit.undoState().undo).toHaveLength(1);
    expect(t.commit.latest('undo')?.label).toBe(
      texts.background.closedNamed('Title of https://example.com/11', 0),
    );
  });

  it('one undo opens it again in front, marked, beside the next one; redo closes it again', async () => {
    const { t, window, current, press } = await reading();
    await press(true, 'next-1');
    // The only tab of its window, with something typed in it by now.
    const next = tab(t, 'next-1')!.chromeTabId;
    const update = vi.mocked(browser.tabs.update);
    for (let round = 0; round < 2; round++) {
      await t.fromView({ type: 'undo' });
      expect(isOpen(t, current)).toBe(true);
      expect(tab(t, 'next-1')!.chromeTabId).toBe(next);
      expect(marked(t, window)).toEqual([current]);
      expect(t.state.sync.tree.get(window)).toMatchObject({ chromeWindowId: 1 });
      expect(strip(t, 1)).toHaveLength(2);
      await t.fromView({ type: 'redo' });
      expect(isOpen(t, current)).toBe(false);
      expect(tab(t, 'next-1')!.chromeTabId).toBe(next);
      expect(update).toHaveBeenLastCalledWith(next, { active: true });
      expect(marked(t, window)).toEqual(['next-1']);
      expect(strip(t, 1)).toEqual([next]);
    }
    expect(t.commit.undoState().undo).toHaveLength(1);
    expect(t.state.sync.tree.childrenOf(window)).toHaveLength(4);
  });

  it('a tab of the window closed just before: one next tab opens, not two', async () => {
    // Before the plan is carried out, and after it.
    for (const late of [false, true]) {
      for (const close of [false, true]) {
        const { t, window, tabs, press } = await reading({ tabs: 2 });
        const [pinned, last] = tabs as [NodeId, NodeId];
        t.commit.enqueue(() => {
          t.state.sync.tree.update<TabNode>(last, { readingMark: true });
          t.state.sync.tree.update<TabNode>(pinned, { pinned: true, readingMark: undefined });
        });
        await t.settle();
        t.browserModel.removeTab(12);
        t.events.tabRemoved(12, { isWindowClosing: false, windowId: 1 });
        if (late) await t.settle();
        if (close)
          t.commit.enqueue(() => void t.state.sync.tree.update<TabNode>(pinned, { pinned: false }));
        await press(close, 'next-1', pinned);
        await t.settle();
        expect(NEXT.map((id) => isOpen(t, id))).toEqual([true, false, false]);
        expect(isOpen(t, pinned)).toBe(!close);
        expect(marked(t, window)).toEqual(['next-1']);
      }
    }
  });

  it('the same where the plan and the button choose different tabs: only the button counts', async () => {
    const { t, tabs, press } = await reading({ tabs: 2 });
    const [pinned, last] = tabs as [NodeId, NodeId];
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>(last, { readingMark: true });
      t.state.sync.tree.update<TabNode>(pinned, { pinned: true, readingMark: undefined });
    });
    await t.settle();
    t.browserModel.removeTab(12);
    t.events.tabRemoved(12, { isWindowClosing: false, windowId: 1 });
    await press(false, 'next-2', pinned);
    await t.settle();
    expect(NEXT.map((id) => isOpen(t, id))).toEqual([false, true, false]);
  });

  it('the tab named opens, also when the queue changed since; one deleted meanwhile does not', async () => {
    const { t, press } = await reading();
    await t.fromView({ type: 'queue', nodeIds: ['next-3'], move: 'next' });
    await press(true, 'next-1');
    expect(isOpen(t, 'next-1')).toBe(true);
    const again = await reading();
    await again.t.fromView({ type: 'delete', nodeId: 'next-1' });
    await again.press(true, 'next-1');
    expect(isOpen(again.t, 'next-2')).toBe(true);
  });

  it('a tab from the queue is out of it, and does not come next again', async () => {
    const { t, current, press } = await reading();
    t.commit.enqueue(() => void t.state.sync.tree.update<TabNode>(current, { queueOrder: 1 }));
    await press(true, 'next-1');
    expect(tab(t, current)?.queueOrder).toBeUndefined();
    await t.fromView({ type: 'step-on', nodeId: 'next-1', close: true });
    expect(isOpen(t, 'next-2')).toBe(true);
    expect(isOpen(t, current)).toBe(false);
  });

  it('the next cannot open: the current one stays open, and there is no step', async () => {
    const { t, window, current, press } = await reading();
    vi.mocked(browser.tabs.create).mockRejectedValue(new Error('refused'));
    await press(true, 'next-1');
    expect(isOpen(t, current)).toBe(true);
    expect(strip(t, 1)).toEqual([11]);
    expect(marked(t, window)).toEqual([current]);
    expect(notices(t)).toContain(texts.background.tabNotOpened('next-1'));
    expect(t.commit.undoState().undo).toEqual([]);
  });

  it('stopped before the current one closes, both are stored', async () => {
    const { t, current, press } = await reading();
    const seen: unknown[] = [];
    vi.mocked(browser.tabs.remove).mockImplementation(async () => {
      for (const node of await t.store.loadNodes()) {
        if (node.type === 'tab' && [current, 'next-1'].includes(node.id)) {
          seen.push([node.id, node.chromeTabId !== null]);
        }
      }
    });
    await press(true, 'next-1');
    expect(seen).toEqual(
      expect.arrayContaining([
        [current, false],
        ['next-1', true],
      ]),
    );
  });

  it('a tab pinned or gone while the next opened stays as it is', async () => {
    const { t, current, press } = await reading();
    const create = vi.mocked(browser.tabs.create).getMockImplementation()!;
    vi.mocked(browser.tabs.create).mockImplementation(((props: never) => {
      t.state.sync.tree.update<TabNode>(current, { pinned: true });
      return (create as unknown as (props: never) => never)(props);
    }) as never);
    await press(true, 'next-1');
    expect(isOpen(t, current)).toBe(true);
    expect(isOpen(t, 'next-1')).toBe(true);
  });

  it('refused for a start tab, whatever the popup sent', async () => {
    const { t, current, press } = await reading();
    t.commit.enqueue(() => void t.state.sync.tree.update<TabNode>(current, { startTab: true }));
    await press(true, 'next-1');
    expect(isOpen(t, current)).toBe(true);
  });

  it('an empty new tab page goes, and undo brings it back; one that shows a page by now is kept', async () => {
    for (const page of ['chrome://newtab/', 'https://example.com/just-typed']) {
      const { t, window, current, press } = await reading();
      t.commit.enqueue(
        () => void t.state.sync.tree.update<TabNode>(current, { url: 'chrome://newtab/' }),
      );
      t.browserModel.windows.get(1)!.tabs[0]!.url = page;
      await press(true, 'next-1');
      expect(isOpen(t, 'next-1')).toBe(true);
      expect(strip(t, 1)).toHaveLength(1);
      expect(tab(t, current) === undefined).toBe(page === 'chrome://newtab/');
      await t.fromView({ type: 'undo' });
      expect(isOpen(t, current)).toBe(true);
      expect(t.state.sync.tree.childrenOf(window)).toHaveLength(4);
    }
  });

  it('a page that asks before it is left stays open; its entry is saved, nothing is lost', async () => {
    const { t, window, current, press } = await reading();
    vi.mocked(browser.tabs.remove).mockResolvedValue(undefined);
    await press(true, 'next-1');
    expect(isOpen(t, current)).toBe(false);
    expect(isOpen(t, 'next-1')).toBe(true);
    // Left only now: its close is a step already, and opens nothing more.
    t.browserModel.removeTab(11);
    t.events.tabRemoved(11, { isWindowClosing: false, windowId: 1 });
    await t.settle();
    expect(tab(t, current)).toBeDefined();
    expect(NEXT.map((id) => isOpen(t, id))).toEqual([true, false, false]);
    expect(marked(t, window)).toEqual(['next-1']);
  });
});

describe('"Open the next, leave this one open"', () => {
  it('opens beside open tabs, takes the mark, and undo makes the first one active again', async () => {
    const { t, window, current, tabs, press } = await reading({ tabs: 2 });
    await press(false, 'next-1');
    expect([current, tabs[1]!, 'next-1'].map((id) => isOpen(t, id))).toEqual([true, true, true]);
    expect(marked(t, window)).toEqual(['next-1']);
    expect(t.commit.undoState().undo).toHaveLength(1);
    const update = vi.mocked(browser.tabs.update);
    update.mockClear();
    await t.fromView({ type: 'undo' });
    expect(isOpen(t, 'next-1')).toBe(false);
    expect(isOpen(t, current)).toBe(true);
    expect(marked(t, window)).toEqual([current]);
    expect(update).toHaveBeenLastCalledWith(11, { active: true });
    update.mockClear();
    await t.fromView({ type: 'redo' });
    expect(isOpen(t, 'next-1')).toBe(true);
    expect(update).not.toHaveBeenCalledWith(11, { active: true });
  });

  it('at random any saved one', async () => {
    const { t, press } = await reading({ mode: 'random' });
    await press(false);
    expect(NEXT.filter((id) => isOpen(t, id))).toHaveLength(1);
  });

  it('after the last saved tab it says that the window starts over, and with none left why', async () => {
    const { t, window, current, press } = await reading();
    t.commit.enqueue(() => void t.state.sync.tree.move(current, window));
    await press(false, 'next-1');
    expect(notices(t)).toContain(texts.background.nextTabWrapped);
    for (const nodeId of NEXT) await t.fromView({ type: 'delete', nodeId });
    await press(false);
    expect(notices(t)).toContain(texts.background.nextTabNone);
  });

  it('no longer worked tab by tab: nothing opens, and it is said', async () => {
    const { t, window, press } = await reading();
    await t.fromView({ type: 'set-next-on-close', nodeId: window, mode: null });
    await press(false, 'next-1');
    expect(isOpen(t, 'next-1')).toBe(false);
    expect(notices(t)).toContain(texts.background.notTabByTab);
  });

  it('in a private window: only this one, nothing stored or logged, and undo keeps the entry', async () => {
    const { t, window, current, press } = await reading({ incognito: true });
    expect(t.state.sync.tree.get(window)?.listId).toBe(PRIVATE_LIST);
    await press(true, 'next-1');
    expect(isOpen(t, current)).toBe(true);
    expect(isOpen(t, 'next-1')).toBe(true);
    await t.fromView({ type: 'undo', area: 'private' });
    expect(tab(t, 'next-1')).toMatchObject({ chromeTabId: null });
    expect(JSON.stringify(await t.store.loadNodes())).not.toContain('next-1');
    expect(JSON.stringify(t.logged)).not.toContain('next-1');
  });
});
