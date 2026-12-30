/**
 * The steps about private windows: they go with their window, count for themselves, and stay
 * where they took something out of or into a private window (`private-steps.ts`). Through the
 * real queue, lists and handlers against a fake browser.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { t as texts } from '../i18n';
import type { FromViewMessage, ToViewMessage } from '../messages';
import type { ListInfo } from '../tree/lists';
import { listOf } from '../tree/lists';
import { listId } from '../tree/test-tree';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TabNode,
  type TreeNode,
  type WindowNode,
} from '../tree/types';
import { HISTORY_AREAS, NO_HISTORY, UNDO_STEPS_KEPT, type HistoryArea } from '../undo-history';
import { WINDOW_CLOSE_GRACE_MS } from './context';
import { areaOf, listsNoted, privatePartsOf, touchesPrivate } from './private-steps';
import { testBackground, type TestBackground } from './test-background';
import { closesEmptied, fakeChrome, openWindow } from './test-chrome';

const VAULT = listId('vault');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, archiveSize: 50 },
];

/** The user's yes to a move between private and normal windows. */
const YES = { reopen: true, leave: true };

const historyIn = (t: TestBackground, area: HistoryArea) => {
  const { private: own = NO_HISTORY, ...normal } = t.commit.undoState();
  return area === 'private' ? own : normal;
};
const labels = (t: TestBackground, area: HistoryArea = 'normal') => {
  const state = historyIn(t, area);
  return { undo: state.undo.map((s) => s.label), redo: state.redo.map((s) => s.label) };
};
/** The id of a step to undo, as the views know it: 0 for the latest. */
const idAt = (t: TestBackground, at: number, area: HistoryArea = 'normal') =>
  historyIn(t, area).undo[at]!.id;
const rename = (t: TestBackground, nodeId: NodeId, name: string) =>
  t.fromView({ type: 'rename', nodeId, name });
const nameOf = (t: TestBackground, id: NodeId) =>
  (t.state.sync.tree.get(id) as WindowNode | undefined)?.name;

/** The user closes a window in the browser. */
async function closed(t: TestBackground, windowId: number): Promise<void> {
  const tabs = t.browserModel.windows.get(windowId)!.tabs.map((tab) => tab.id);
  t.browserModel.windows.delete(windowId);
  for (const id of tabs) t.events.tabRemoved(id, { windowId, isWindowClosing: true });
  t.events.windowRemoved(windowId);
  await t.settle();
}

/** Past the time after which the background takes a window as closed by the user. */
const grace = async (t: TestBackground) => {
  await vi.advanceTimersByTimeAsync(WINDOW_CLOSE_GRACE_MS + 200);
  await t.settle();
};

/** Everything the steps, the views and the session's memory hold, as text. */
const held = (t: TestBackground) =>
  JSON.stringify([
    ...HISTORY_AREAS.flatMap((area) =>
      (['undo', 'redo'] as const).flatMap((kind) =>
        t.commit
          .stepsOf(kind, area)
          .map((step) => [
            step.label,
            [...step.previous],
            [...step.nodesAfter],
            [...(step.across ?? [])],
          ]),
      ),
    ),
    t.views.filter((m: ToViewMessage) => m.type === 'undo-state').at(-1),
    t.session.at(-1),
  ]);

const savedTab = (id: string) => ({
  id,
  type: 'tab' as const,
  chromeTabId: null,
  url: `https://saved.example/${id}`,
  title: id,
  pinned: false,
  active: false,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a private window closes', () => {
  it('its steps go from undo and redo, also in the open views; the others stay', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    const q = await openWindow(t, 8, { incognito: true });
    fakeChrome(t);
    await rename(t, n.window, 'normal');
    await rename(t, p.window, 'secret one');
    await rename(t, q.window, 'other');
    await rename(t, p.window, 'secret two');
    await t.fromView({ type: 'undo', area: 'private' });
    expect(labels(t, 'private').redo).toEqual([texts.background.renamed('secret two')]);
    t.views.length = 0;

    await closed(t, 7);
    const [other, normal] = ['other', 'normal'].map((name) => texts.background.renamed(name));
    expect(labels(t)).toEqual({ undo: [normal], redo: [] });
    expect(labels(t, 'private')).toEqual({ undo: [other], redo: [] });
    const told = t.views.filter((m: ToViewMessage) => m.type === 'undo-state').at(-1);
    expect(told).toMatchObject({
      undo: [{ label: normal }],
      private: { undo: [{ label: other }], redo: [] },
    });
    expect(held(t)).not.toContain('secret');
    expect(held(t)).not.toContain('example.com/71');

    // Undo goes on with what is left.
    await t.fromView({ type: 'undo', area: 'private' });
    expect(nameOf(t, q.window)).toBeUndefined();
    expect(nameOf(t, n.window)).toBe('normal');
    await t.fromView({ type: 'undo' });
    expect(nameOf(t, n.window)).toBeUndefined();
  });

  it('while it is open, a tab closed in it comes back; its last tab closes the window', async () => {
    const t = await testBackground({ lists: LISTS });
    await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    t.browserModel.removeTab(72);
    t.events.tabRemoved(72, { windowId: 7, isWindowClosing: false });
    await t.settle();
    expect(labels(t, 'private').undo).toHaveLength(1);
    await t.fromView({ type: 'undo', area: 'private' });
    expect(t.state.sync.tree.get(p.tabs[1]!)?.parentId).toBe(p.window);
    expect(t.browserModel.windows.get(7)!.tabs).toHaveLength(2);

    await closed(t, 7);
    for (const area of HISTORY_AREAS) expect(labels(t, area)).toEqual({ undo: [], redo: [] });
    expect(t.commit.undoState().private).toBeUndefined();
  });

  it('closed or deleted in Tab-Bat: no step that would keep it, and redo stays', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    await rename(t, n.window, 'normal');
    await t.fromView({ type: 'undo' });
    await t.fromView({ type: 'delete', nodeId: p.window });
    expect(t.state.sync.tree.get(p.window)).toBeUndefined();
    expect(labels(t)).toEqual({ undo: [], redo: [texts.background.renamed('normal')] });
    expect(held(t)).not.toContain('example.com/7');
  });

  it('a step of a private and a normal window keeps the normal part, without the names', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    await rename(t, p.window, 'secret');
    fakeChrome(t);
    await t.fromView({ type: 'set-favorite', nodeIds: [p.window, n.window], favorite: true });
    // One action on both kinds is one normal step.
    expect(labels(t).undo).toEqual([expect.stringContaining('secret')]);
    expect(labels(t, 'private').undo).toHaveLength(1);
    expect((t.state.sync.tree.get(n.window) as WindowNode).favoriteAt).toBeDefined();

    await closed(t, 7);
    expect(labels(t).undo).toHaveLength(1);
    expect(held(t)).not.toContain('secret');
    expect(held(t)).not.toContain(p.window);
    await t.fromView({ type: 'undo' });
    expect((t.state.sync.tree.get(n.window) as WindowNode).favoriteAt).toBeUndefined();
    expect(t.state.sync.tree.get(p.window)).toBeUndefined();
  });

  it('a normal tab moved into it stays a step: undo brings it back as a normal tab', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    await rename(t, p.window, 'secret');
    await t.fromView({
      type: 'move',
      nodeId: n.tabs[0]!,
      targetId: p.window,
      position: 'inside',
      reopen: true,
      leave: true,
    });
    expect(listOf(t.state.sync.tree.map, n.tabs[0]!)).toBe(PRIVATE_LIST);
    await closed(t, 7);
    expect(labels(t).undo).toHaveLength(1);
    // Nothing else of the private window is held by it.
    expect(held(t)).not.toContain('example.com/71');
    expect(held(t)).not.toContain('secret');
    await t.fromView({ type: 'undo' });
    expect(t.state.sync.tree.get(n.tabs[0]!)?.parentId).toBe(n.window);
    expect(listOf(t.state.sync.tree.map, n.tabs[0]!)).toBe(MAIN_LIST);
    expect(t.state.sync.tree.get(p.window)).toBeUndefined();
  });

  it('moved there together with a private tab: the step stays without the name of that one', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    const q = await openWindow(t, 8, { incognito: true });
    fakeChrome(t);
    const agreed = { reopen: true, leave: true };
    await t.fromView({
      type: 'batch',
      label: 'Moved',
      step: 'moved',
      messages: [
        { type: 'move', nodeId: p.tabs[0]!, targetId: q.window, position: 'inside', ...agreed },
        // Without a name of its own: the step is named by the private tab.
        { type: 'move', nodeId: n.window, targetId: q.window, position: 'after', ...agreed },
      ],
    });
    expect(labels(t).undo[0]).toContain('example.com/71');
    await closed(t, 8);
    expect(labels(t).undo).toEqual(['Moved']);
    expect(held(t)).not.toContain('example.com/71');
    // The window moved is open privately itself: asked, as any move out.
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(listOf(t.state.sync.tree.map, n.window)).toBe(MAIN_LIST);
    expect(t.state.sync.tree.get(n.tabs[0]!)?.parentId).toBe(n.window);
    expect(t.state.sync.tree.get(p.tabs[0]!)).toBeUndefined();
  });

  it('a nested private tab moved out keeps only the window it was in, not the tab above it', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true, tabs: 3 });
    fakeChrome(t);
    const [above, moved] = p.tabs as [NodeId, NodeId];
    await rename(t, p.window, 'secret');
    await t.fromView({ type: 'move', nodeId: moved, targetId: above, position: 'inside' });
    await t.fromView({
      type: 'move',
      nodeId: moved,
      targetId: n.window,
      position: 'inside',
      ...YES,
    });
    await closed(t, 7);
    expect(labels(t).undo).toHaveLength(1);
    expect(held(t)).toContain('example.com/72');
    for (const gone of ['example.com/71', 'example.com/73', 'secret']) {
      expect(held(t), gone).not.toContain(gone);
    }

    // Back in the private windows, in a window of its own, and redo takes it out again.
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(listOf(t.state.sync.tree.map, moved)).toBe(PRIVATE_LIST);
    expect(t.state.sync.tree.get(moved)?.parentId).toBe(p.window);
    expect(t.state.sync.tree.get(above)).toBeUndefined();
    expect(t.state.sync.tree.hasOpen(p.window)).toBe(true);
    await t.fromView({ type: 'redo', leave: [PRIVATE_LIST] });
    expect(t.state.sync.tree.get(moved)?.parentId).toBe(n.window);
  });

  it('of the window a private tab was moved out of, the step keeps no name', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    await rename(t, p.window, 'secret');
    const moved = p.tabs[0]!;
    await t.fromView({
      type: 'move',
      nodeId: moved,
      targetId: n.window,
      position: 'inside',
      ...YES,
    });
    await closed(t, 7);
    expect(labels(t).undo).toHaveLength(1);
    expect(held(t)).not.toContain('secret');
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(t.state.sync.tree.get(moved)?.parentId).toBe(p.window);
    expect(nameOf(t, p.window)).toBeUndefined();
  });

  it('a private window merged into a normal one comes back whole, with what is nested in it', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    const [above, below] = p.tabs as [NodeId, NodeId];
    fakeChrome(t);
    closesEmptied(t);
    await rename(t, p.window, 'mine');
    await t.fromView({ type: 'move', nodeId: below, targetId: above, position: 'inside' });
    await t.fromView({
      type: 'move',
      nodeId: p.window,
      targetId: n.window,
      position: 'inside',
      ...YES,
    });
    await t.settle();
    expect(t.state.sync.tree.get(p.window)).toBeUndefined();
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(nameOf(t, p.window)).toBe('mine');
    expect(t.state.sync.tree.get(above)?.parentId).toBe(p.window);
    expect(t.state.sync.tree.get(below)?.parentId).toBe(above);
  });

  it('a step from inside it goes also when its tab lives on elsewhere, with the page of then', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    const tab = p.tabs[0]!;
    await rename(t, n.window, 'normal');
    await t.fromView({ type: 'set-favorite', nodeIds: [tab], favorite: true });
    await t.fromView({ type: 'set-favorite', nodeIds: [tab, n.tabs[0]!], favorite: false });
    expect(held(t)).toContain('example.com/71');
    // It goes on to another page, and out with that one.
    Object.assign(t.browserModel.windows.get(7)!.tabs[0]!, {
      url: 'https://ok.example/',
      title: 'Fine',
    });
    t.events.tabUpdated(71, { url: 'https://ok.example/' }, t.browserModel.tab(71)!);
    await t.settle();
    await t.fromView({ type: 'move', nodeId: tab, targetId: n.window, position: 'inside', ...YES });
    await closed(t, 7);
    expect(held(t)).not.toContain('example.com/71');
    expect(t.state.sync.tree.get(tab)?.parentId).toBe(n.window);
    expect(labels(t).undo.at(-1)).toBe(texts.background.renamed('normal'));
  });

  it('a step from inside it goes also when the whole window was moved to a normal list', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    closesEmptied(t);
    await t.fromView({ type: 'set-favorite', nodeIds: [p.tabs[0]!], favorite: true });
    Object.assign(t.browserModel.windows.get(7)!.tabs[0]!, {
      url: 'https://ok.example/',
      title: 'Fine',
    });
    t.events.tabUpdated(71, { url: 'https://ok.example/' }, t.browserModel.tab(71)!);
    await t.settle();
    await t.fromView({
      type: 'move',
      nodeId: p.window,
      targetId: n.window,
      position: 'after',
      ...YES,
    });
    await t.settle();
    expect(listOf(t.state.sync.tree.map, p.window)).toBe(MAIN_LIST);
    expect(t.browserModel.windows.has(7)).toBe(false);
    expect(held(t)).not.toContain('example.com/71');
    // The move itself stays, and brings the window back whole.
    expect(labels(t).undo).toHaveLength(1);
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(listOf(t.state.sync.tree.map, p.window)).toBe(PRIVATE_LIST);
    expect(t.state.sync.tree.childrenOf(p.window).map(({ id }) => id)).toEqual(p.tabs);
  });

  it('a tab moved on to another private window takes no step of the closed one along', async () => {
    const t = await testBackground({ lists: LISTS });
    const p = await openWindow(t, 7, { incognito: true });
    const q = await openWindow(t, 8, { incognito: true });
    fakeChrome(t);
    await t.fromView({ type: 'set-favorite', nodeIds: [p.tabs[0]!], favorite: true });
    await t.fromView({ type: 'move', nodeId: p.tabs[0]!, targetId: q.window, position: 'inside' });
    await closed(t, 7);
    expect(held(t)).not.toContain('example.com/71');
    await closed(t, 8);
    expect(labels(t)).toEqual({ undo: [], redo: [] });
  });

  it('the step clicked in the history, though private ones went before it: not one more', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    for (const name of ['b', 'c']) await rename(t, n.window, name);
    await rename(t, p.window, 'secret');
    await rename(t, n.window, 'd');
    const [c, secret] = [idAt(t, 1), idAt(t, 0, 'private')];
    await closed(t, 7);
    // The private step itself: gone, and nothing is taken in its place.
    t.views.length = 0;
    await t.fromView({ type: 'undo', area: 'private', through: secret });
    expect(nameOf(t, n.window)).toBe('d');
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.stepGone('undo'),
    });
    await t.fromView({ type: 'undo', through: c });
    expect(nameOf(t, n.window)).toBe('b');
    expect(labels(t).undo).toHaveLength(1);
  });

  it('a private part the browser refuses, or that is gone, does not cost the normal tab its step', async () => {
    for (const how of ['refused', 'gone'] as const) {
      for (const menu of [false, true]) {
        const t = await testBackground({ lists: LISTS });
        const n = await openWindow(t, 1);
        const p = await openWindow(t, 7, { incognito: true });
        const q = await openWindow(t, 8, { incognito: true });
        fakeChrome(t);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.mocked(browser.tabs.move).mockRejectedValue(new Error('Tabs cannot be edited'));
        const other = how === 'refused' ? p.tabs[0]! : 'gone';
        const ids = [n.tabs[0]!, other];
        await t.fromView(
          menu
            ? { type: 'move-to-target', nodeIds: ids, targetId: q.window, ...YES }
            : {
                type: 'batch',
                label: 'Moved',
                step: 'moved',
                messages: ids.map((nodeId) => ({
                  type: 'move',
                  nodeId,
                  targetId: q.window,
                  position: 'inside',
                  ...YES,
                })),
              },
        );
        expect(t.state.sync.tree.get(p.tabs[0]!)?.parentId).toBe(p.window);
        expect(t.state.sync.tree.get(n.tabs[0]!)?.parentId).toBe(q.window);
        // The label says what moved, not what was asked for.
        expect(labels(t).undo).toEqual([
          texts.background.moved('Title of https://example.com/11', 0),
        ]);
        await closed(t, 8);
        await t.fromView({ type: 'undo' });
        expect(t.state.sync.tree.get(n.tabs[0]!)?.parentId).toBe(n.window);
        vi.restoreAllMocks();
      }
    }
  });

  it('the label of a move of several leaves out the one that stayed where it was', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const create = vi.mocked(browser.tabs.create).getMockImplementation() as unknown as (
      props: object,
    ) => Promise<unknown>;
    vi.mocked(browser.tabs.create).mockImplementation(((props: { url?: string }) =>
      props.url === 'https://example.com/12'
        ? Promise.reject(new Error('No'))
        : create(props)) as never);
    await t.fromView({
      type: 'batch',
      label: 'Moved',
      step: 'moved',
      messages: n.tabs.map((nodeId) => ({
        type: 'move',
        nodeId,
        targetId: p.window,
        position: 'inside',
        ...YES,
      })),
    });
    expect(t.state.sync.tree.get(n.tabs[0]!)?.parentId).toBe(p.window);
    expect(t.state.sync.tree.get(n.tabs[1]!)?.parentId).toBe(n.window);
    expect(labels(t).undo).toEqual([texts.background.moved('Title of https://example.com/11', 0)]);
  });

  it('redo of a move that takes the last tab of a normal window leaves no empty window', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1, { tabs: 1 });
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    closesEmptied(t);
    await t.fromView({
      type: 'move',
      nodeId: n.tabs[0]!,
      targetId: p.window,
      position: 'inside',
      ...YES,
    });
    await t.settle();
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(t.state.sync.tree.get(n.tabs[0]!)?.parentId).toBe(n.window);
    await t.fromView({ type: 'redo' });
    await t.settle();
    expect(t.state.sync.tree.get(n.window)).toBeUndefined();
    expect(t.state.sync.tree.get(n.tabs[0]!)?.parentId).toBe(p.window);
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(t.state.sync.tree.get(n.tabs[0]!)?.parentId).toBe(n.window);
    expect(t.state.sync.tree.hasOpen(n.window)).toBe(true);
  });

  it('the steps of a private list are not touched', async () => {
    const t = await testBackground({ lists: LISTS });
    const v = await openWindow(t, 2, { list: VAULT });
    await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    await rename(t, v.window, 'kept');
    await closed(t, 7);
    await closed(t, 2);
    expect(labels(t).undo).toContain(texts.background.renamed('kept'));
  });

  it('a run of undo that closes it takes only the steps chosen', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true, tabs: 1 });
    const q = await openWindow(t, 8, { incognito: true });
    fakeChrome(t);
    // Closing its last tab closes the window, as in the browser.
    const remove = vi.mocked(browser.tabs.remove).getMockImplementation()!;
    vi.mocked(browser.tabs.remove).mockImplementation((async (ids: number[]) => {
      await remove(ids, undefined as never);
      if (t.browserModel.windows.get(7)?.tabs.length !== 0) return;
      t.browserModel.windows.delete(7);
      t.events.windowRemoved(7);
    }) as never);
    for (const name of ['one', 'two']) await rename(t, n.window, name);
    await rename(t, p.window, 'secret');
    await t.fromView({
      type: 'move',
      nodeId: n.tabs[0]!,
      targetId: p.window,
      position: 'inside',
      reopen: true,
      leave: true,
    });
    // Only the normal tab is left in the first.
    await t.fromView({ type: 'move', nodeId: p.tabs[0]!, targetId: q.window, position: 'inside' });
    expect(labels(t).undo).toHaveLength(3);
    expect(labels(t, 'private').undo).toHaveLength(2);

    // Two chosen: the tab back out, which closes the window. What it had is in the other one.
    await t.fromView({ type: 'undo', through: idAt(t, 1), leave: [PRIVATE_LIST] });
    expect(t.state.sync.tree.get(p.window)).toBeUndefined();
    expect(nameOf(t, n.window)).toBe('one');
    expect(labels(t).undo).toHaveLength(1);
    await closed(t, 8);
    expect(held(t)).not.toContain('secret');
    expect(held(t)).not.toContain('example.com/71');
  });
});

describe('the limits', () => {
  it('private steps count for themselves: neither kind pushes out the other', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    await rename(t, n.window, 'first normal');
    await rename(t, p.window, 'first private');
    for (let i = 0; i < UNDO_STEPS_KEPT; i++) await rename(t, p.window, `p${i}`);
    expect(labels(t).undo).toEqual([texts.background.renamed('first normal')]);
    expect(labels(t, 'private').undo).toHaveLength(UNDO_STEPS_KEPT);
    expect(labels(t, 'private').undo.at(-1)).toBe(texts.background.renamed('p0'));

    for (let i = 0; i < UNDO_STEPS_KEPT; i++) await rename(t, n.window, `n${i}`);
    expect(labels(t).undo).toHaveLength(UNDO_STEPS_KEPT);
    expect(labels(t).undo.at(-1)).toBe(texts.background.renamed('n0'));
    expect(labels(t, 'private').undo).toHaveLength(UNDO_STEPS_KEPT);
  });
});

describe('clearing the history', () => {
  it('forgets undo and redo, in the views and in the session too', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    await rename(t, n.window, 'one');
    await rename(t, n.window, 'two');
    await t.fromView({ type: 'undo' });
    await t.fromView({ type: 'clear-history' });
    expect(labels(t)).toEqual({ undo: [], redo: [] });
    expect(t.views.at(-1)).toMatchObject({ type: 'undo-state', undo: [], redo: [] });
    expect(held(t)).not.toContain('one');
    expect(nameOf(t, n.window)).toBe('one');
    await t.fromView({ type: 'undo' });
    expect(nameOf(t, n.window)).toBe('one');
  });

  it('clears the history asked for, not the other one', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    await rename(t, n.window, 'normal');
    await rename(t, p.window, 'secret');
    await t.fromView({ type: 'clear-history', area: 'private' });
    expect(held(t)).not.toContain('secret');
    expect(labels(t).undo).toHaveLength(1);
    await rename(t, p.window, 'secret two');
    await t.fromView({ type: 'clear-history' });
    expect(labels(t).undo).toEqual([]);
    expect(labels(t, 'private').undo).toHaveLength(1);
  });
});

describe('two histories', () => {
  /** A normal window `n` and two private ones, `p` and `q`. */
  async function both() {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    const q = await openWindow(t, 8, { incognito: true });
    fakeChrome(t);
    closesEmptied(t);
    return { t, n, p, q };
  }
  const childrenOf = (t: TestBackground, id: NodeId) =>
    t.state.sync.tree.childrenOf(id).map((node) => node.id);
  /** What the views were told about the history of the latest action. */
  const acted = (t: TestBackground) =>
    t.views.flatMap((m: ToViewMessage) => (m.type === 'acted' ? [m.area] : []));

  it('undo and redo of one leave the entries and the steps of the other as they are', async () => {
    const { t, n, p } = await both();
    await rename(t, n.window, 'normal');
    await rename(t, p.window, 'secret');
    await t.fromView({ type: 'undo' });
    expect([nameOf(t, n.window), nameOf(t, p.window)]).toEqual([undefined, 'secret']);
    // A new private step does not take the normal redo away.
    await rename(t, p.window, 'secret two');
    expect(labels(t).redo).toHaveLength(1);
    await t.fromView({ type: 'undo', area: 'private' });
    await t.fromView({ type: 'redo' });
    expect([nameOf(t, n.window), nameOf(t, p.window)]).toEqual(['normal', 'secret']);
    expect(labels(t, 'private')).toEqual({
      undo: [texts.background.renamed('secret')],
      redo: [texts.background.renamed('secret two')],
    });
  });

  it('a deletion done again leaves nothing behind, in both', async () => {
    for (const kind of ['n', 'p'] as const) {
      const { t, ...windows } = await both();
      const { window, tabs } = windows[kind];
      const [first, last] = tabs as [NodeId, NodeId];
      const area = kind === 'p' ? { area: 'private' as const } : {};
      await t.fromView({ type: 'delete', nodeId: last });
      expect(childrenOf(t, window)).toEqual([first]);
      await t.fromView({ type: 'undo', ...area });
      expect(childrenOf(t, window)).toEqual([first, last]);
      await t.fromView({ type: 'redo', ...area });
      expect(childrenOf(t, window)).toEqual([first]);
    }
  });

  it('a move between the kinds is a normal step, in both directions', async () => {
    const { t, n, p } = await both();
    await t.fromView({
      type: 'move',
      nodeId: n.tabs[0]!,
      targetId: p.window,
      position: 'inside',
      ...YES,
    });
    await t.fromView({
      type: 'move',
      nodeId: p.tabs[0]!,
      targetId: n.window,
      position: 'inside',
      ...YES,
    });
    expect(labels(t).undo).toHaveLength(2);
    expect(t.commit.undoState().private).toBeUndefined();
  });

  it('reordering and moving within the private windows are private steps', async () => {
    const { t, p, q } = await both();
    const [first, second] = p.tabs as [NodeId, NodeId];
    await t.fromView({ type: 'move', nodeId: first, targetId: second, position: 'after' });
    expect(childrenOf(t, p.window)).toEqual([second, first]);
    await t.fromView({ type: 'move', nodeId: first, targetId: q.window, position: 'inside' });
    expect(labels(t)).toEqual({ undo: [], redo: [] });
    expect(labels(t, 'private').undo).toHaveLength(2);
    await t.fromView({ type: 'undo', area: 'private' });
    expect(childrenOf(t, p.window)).toEqual([second, first]);
    expect(childrenOf(t, q.window)).toEqual(q.tabs);
    await t.fromView({ type: 'undo', area: 'private' });
    expect(childrenOf(t, p.window)).toEqual([first, second]);
    await t.fromView({ type: 'redo', area: 'private' });
    expect(childrenOf(t, p.window)).toEqual([second, first]);
  });

  it('a private window merged into another comes back with its name', async () => {
    const { t, p, q } = await both();
    await rename(t, p.window, 'mine');
    await t.fromView({ type: 'move', nodeId: p.window, targetId: q.window, position: 'inside' });
    await t.settle();
    expect(t.state.sync.tree.get(p.window)).toBeUndefined();
    expect(childrenOf(t, q.window)).toEqual(expect.arrayContaining(p.tabs));
    await t.fromView({ type: 'undo', area: 'private' });
    await t.settle();
    expect(nameOf(t, p.window)).toBe('mine');
    expect(childrenOf(t, p.window)).toEqual(p.tabs);
    expect(listOf(t.state.sync.tree.map, p.window)).toBe(PRIVATE_LIST);
    expect(childrenOf(t, q.window)).toEqual(q.tabs);
    const { chromeWindowId } = t.state.sync.tree.get(p.window) as WindowNode;
    expect(t.browserModel.windows.get(chromeWindowId!)?.incognito).toBe(true);

    // Back, it counts for itself: closed, nothing of it stays, though the other one is open.
    await closed(t, chromeWindowId!);
    await grace(t);
    expect(nameOf(t, q.window)).toBeUndefined();
    expect(held(t)).not.toContain('example.com/71');
    expect(held(t)).not.toContain(p.window);
  });

  it('merged, its content is kept as long as the window it went into, no longer', async () => {
    const { t, p, q } = await both();
    await openWindow(t, 9, { incognito: true });
    await rename(t, p.window, 'mine');
    await t.fromView({ type: 'move', nodeId: p.window, targetId: q.window, position: 'inside' });
    await t.settle();
    expect(held(t)).toContain('mine');
    await closed(t, 8);
    expect(held(t)).not.toContain('mine');
    expect(held(t)).not.toContain('example.com/71');
  });

  it('the last tab moved to another private window: undo opens its window again', async () => {
    const { t, q } = await both();
    const r = await openWindow(t, 9, { incognito: true, tabs: 1 });
    const only = r.tabs[0]!;
    await t.fromView({ type: 'move', nodeId: only, targetId: q.window, position: 'inside' });
    await grace(t);
    expect(t.state.sync.tree.get(r.window)).toBeUndefined();
    await t.fromView({ type: 'undo', area: 'private' });
    await grace(t);
    expect(t.state.sync.tree.get(only)?.parentId).toBe(r.window);
    expect(t.state.sync.tree.hasOpen(r.window)).toBe(true);
  });

  it('a private step never touches what was moved to a list since', async () => {
    const { t, n, p } = await both();
    await t.fromView({ type: 'set-favorite', nodeIds: p.tabs, favorite: true });
    const [out, stays] = p.tabs as [NodeId, NodeId];
    await t.fromView({ type: 'move', nodeId: out, targetId: n.window, position: 'inside', ...YES });
    const now = structuredClone(t.state.sync.tree.get(out));
    await t.fromView({ type: 'undo', area: 'private' });
    expect(t.state.sync.tree.get(out)).toEqual(now);
    expect((t.state.sync.tree.get(stays) as TabNode).favoriteAt).toBeUndefined();
    // Moved out alone, the step has nothing left.
    await t.fromView({ type: 'set-favorite', nodeIds: [stays], favorite: true });
    await t.fromView({
      type: 'move',
      nodeId: stays,
      targetId: n.window,
      position: 'inside',
      ...YES,
    });
    expect(labels(t, 'private').undo).toEqual([]);
  });

  it('the last private window closes: its history goes, the normal one stays', async () => {
    const { t, n, p } = await both();
    await rename(t, n.window, 'normal');
    await rename(t, p.window, 'secret');
    await closed(t, 8);
    expect(labels(t, 'private').undo).toHaveLength(1);
    await closed(t, 7);
    expect(t.commit.undoState().private).toBeUndefined();
    expect(labels(t).undo).toEqual([texts.background.renamed('normal')]);
  });

  it('what the private history holds of a note beside the windows goes then too', async () => {
    const { t, p } = await both();
    await closed(t, 8);
    await t.fromView({
      type: 'insert',
      node: { id: 'note', type: 'note' },
      parentId: p.window,
      index: 0,
    });
    await t.fromView({ type: 'move', nodeId: 'note', targetId: p.window, position: 'after' });
    expect(t.state.sync.tree.get('note')?.parentId).toBe(ROOT_ID);
    expect(listOf(t.state.sync.tree.map, 'note')).toBe(PRIVATE_LIST);
    for (const text of ['secret', 'secret two']) await rename(t, 'note', text);
    expect(labels(t, 'private').undo.length).toBeGreaterThan(1);
    await closed(t, 7);
    expect(t.commit.undoState().private).toBeUndefined();
  });

  it.each([true, false])(
    'its last tab deleted closes a private window: nothing of it stays, though one moved on (at once: %s)',
    async (atOnce) => {
      const { t, p, q } = await both();
      const [first, last] = p.tabs as [NodeId, NodeId];
      const messages: FromViewMessage[] = [
        { type: 'move', nodeId: first, targetId: q.window, position: 'inside' },
        { type: 'delete', nodeId: last },
      ];
      if (atOnce) await t.fromView({ type: 'batch', label: 'Both', messages } as FromViewMessage);
      else for (const message of messages) await t.fromView(message);
      await grace(t);
      expect(t.state.sync.tree.get(p.window)).toBeUndefined();
      expect(held(t)).not.toContain('example.com/72');
    },
  );

  it('a whole window moved to a list: the step keeps nothing it had only privately', async () => {
    const { t, p } = await both();
    await rename(t, p.window, 'secret');
    t.commit.enqueue(() => {
      t.commit.allowCrossing('user-move');
      const { tree } = t.state.sync;
      const window = { listId: MAIN_LIST, name: undefined, chromeWindowId: null };
      tree.update<WindowNode>(p.window, window);
      return { label: 'Moved' };
    });
    await t.settle();
    expect(labels(t).undo).toHaveLength(1);
    await closed(t, 7);
    expect(held(t)).not.toContain('secret');
    expect(labels(t).undo.at(-1)).toBe('Moved');
  });

  it('a list that leaves takes only the normal history along', async () => {
    const { t, n, p } = await both();
    await rename(t, n.window, 'normal');
    await rename(t, p.window, 'secret');
    t.commit.forgetSteps();
    expect(labels(t).undo).toEqual([]);
    expect(labels(t, 'private').undo).toHaveLength(1);
  });

  it('says which history the latest action went to', async () => {
    const { t, n, p } = await both();
    await rename(t, n.window, 'normal');
    await rename(t, p.window, 'secret');
    await t.fromView({ type: 'undo' });
    expect(acted(t)).toEqual(['normal', 'private', 'normal']);
    // What closes in the browser counts too.
    t.browserModel.removeTab(72);
    t.events.tabRemoved(72, { windowId: 7, isWindowClosing: false });
    await t.settle();
    expect(acted(t).at(-1)).toBe('private');
  });

  it('undo over the line gives back the copies: nothing the entry became on the other side', async () => {
    const { t, n, p } = await both();
    const tab = p.tabs[0]!;
    const favorite = () => (t.state.sync.tree.get(tab) as TabNode).favoriteAt !== undefined;
    await t.fromView({ type: 'move', nodeId: tab, targetId: n.window, position: 'inside', ...YES });
    await t.fromView({ type: 'set-favorite', nodeIds: [tab], favorite: true });
    expect(favorite()).toBe(true);
    // The mark set in the list stands before the move: only the move is taken back.
    t.commit.taken('undo', t.commit.latest('undo')!);
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(listOf(t.state.sync.tree.map, tab)).toBe(PRIVATE_LIST);
    expect(favorite()).toBe(false);
  });
});

describe('private entries that are gone', () => {
  /** A normal window `n` and two private ones, `p` and `q`. */
  async function open(lists = LISTS) {
    const t = await testBackground({ lists });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    const q = await openWindow(t, 8, { incognito: true });
    fakeChrome(t);
    closesEmptied(t);
    return { t, n, p, q };
  }
  const has = (t: TestBackground, id: NodeId) => t.state.sync.tree.get(id) !== undefined;
  const privateWindows = (t: TestBackground) =>
    t.state.sync.tree
      .childrenOf(ROOT_ID)
      .filter((n) => n.type === 'window' && n.listId === PRIVATE_LIST);
  const inOne = (messages: FromViewMessage[]) =>
    ({ type: 'batch', label: 'Both', messages }) as FromViewMessage;

  it('"Delete everything" ends the private history, though its windows stay open', async () => {
    // Without the private list: its key is not here, and nothing is deleted without its backup.
    const { t, p } = await open(LISTS.slice(0, 1));
    await rename(t, p.window, 'secret');
    await t.fromView({ type: 'set-favorite', nodeIds: [p.window], favorite: true });
    await rename(t, p.window, 'secret two');
    await t.fromView({ type: 'undo', area: 'private' });
    await t.fromView({ type: 'clear-all' });
    await t.settle();
    expect(t.commit.undoState().private).toBeUndefined();
    await t.fromView({ type: 'undo', area: 'private' });
    expect(privateWindows(t)).toHaveLength(2);
    // Taken back, the windows are theirs again, once.
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    await t.settle();
    expect(privateWindows(t)).toHaveLength(2);
    expect(nameOf(t, p.window)).toBe('secret');
    await closed(t, 7);
    await closed(t, 8);
    expect(privateWindows(t)).toEqual([]);
    expect(held(t)).not.toContain('secret');
  });

  it('a private tab deleted stays so when a move below it is undone', async () => {
    const { t, n, p } = await open();
    const [tab, above] = [n.tabs[0]!, p.tabs[0]!];
    await t.fromView({ type: 'move', nodeId: tab, targetId: above, position: 'inside', ...YES });
    await t.fromView({ type: 'delete', nodeId: above });
    expect(has(t, above)).toBe(false);
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(listOf(t.state.sync.tree.map, tab)).toBe(MAIN_LIST);
    expect(has(t, above)).toBe(false);
  });

  it('a normal tab deleted below a private one, back in its list by undo, leaves the private history', async () => {
    const { t, n, p } = await open();
    const [tab, above] = [n.tabs[0]!, p.tabs[0]!];
    await t.fromView({ type: 'move', nodeId: tab, targetId: above, position: 'inside', ...YES });
    await t.fromView({ type: 'delete', nodeId: above, withChildren: true });
    const known = () => t.commit.stepsOf('undo', 'private').flatMap((s) => [...s.previous.keys()]);
    expect(known()).toEqual(expect.arrayContaining([tab, above]));
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(listOf(t.state.sync.tree.map, tab)).toBe(MAIN_LIST);
    expect(known()).toContain(above);
    expect(known()).not.toContain(tab);
  });

  it('a private tab moved out of one deleted since comes back into its window', async () => {
    const { t, n, p } = await open();
    const [above, tab] = p.tabs as [NodeId, NodeId];
    await t.fromView({ type: 'move', nodeId: tab, targetId: above, position: 'inside' });
    await openWindow(t, 9, { incognito: true });
    await t.fromView({
      type: 'insert',
      node: { id: 'note', type: 'note' },
      parentId: p.window,
      index: 0,
    });
    await t.fromView({ type: 'move', nodeId: tab, targetId: n.window, position: 'inside', ...YES });
    t.browserModel.addTab(7, 79, 'https://example.com/79');
    t.events.tabCreated(t.browserModel.tab(79)!);
    await t.settle();
    await t.fromView({ type: 'delete', nodeId: above });
    await t.fromView({ type: 'undo' });
    expect(t.state.sync.tree.get(tab)?.parentId).toBe(p.window);
    expect(has(t, above)).toBe(false);
  });

  it('a step about a normal and a private tab does not bring the private one back', async () => {
    const { t, n, p } = await open();
    const [normal, own] = [n.tabs[0]!, p.tabs[0]!];
    await t.fromView({ type: 'set-favorite', nodeIds: [normal, own], favorite: true });
    await t.fromView({ type: 'delete', nodeId: own });
    await t.fromView({ type: 'undo' });
    expect((t.state.sync.tree.get(normal) as TabNode).favoriteAt).toBeUndefined();
    expect(has(t, own)).toBe(false);
    // Its own history does.
    await t.fromView({ type: 'undo', area: 'private' });
    expect(has(t, own)).toBe(true);
  });

  it('an older private step does not bring back what one action deleted in both', async () => {
    const { t, n, p } = await open();
    const [normal, own] = [n.tabs[0]!, p.tabs[0]!];
    await t.fromView({ type: 'set-favorite', nodeIds: [own], favorite: true });
    await t.fromView(
      inOne([
        { type: 'delete', nodeId: normal },
        { type: 'delete', nodeId: own },
      ]),
    );
    await t.fromView({ type: 'undo', area: 'private' });
    expect([has(t, normal), has(t, own)]).toEqual([false, false]);
    await t.fromView({ type: 'undo' });
    expect([has(t, normal), has(t, own)]).toEqual([true, true]);
  });

  it('a private step goes once taking it back would change nothing', async () => {
    const { t, n, p, q } = await open();
    const [first, second] = p.tabs as [NodeId, NodeId];
    // Moved on to another private window, and the one it came from closed.
    await t.fromView({ type: 'move', nodeId: first, targetId: q.window, position: 'inside' });
    expect(labels(t, 'private').undo).toHaveLength(1);
    await closed(t, 7);
    expect(t.commit.undoState().private).toBeUndefined();
    void second;
    // Moved between private windows, then out of them.
    const r = await openWindow(t, 9, { incognito: true });
    const tab = r.tabs[0]!;
    await t.fromView({ type: 'move', nodeId: tab, targetId: q.window, position: 'inside' });
    await t.fromView({ type: 'move', nodeId: tab, targetId: n.window, position: 'inside', ...YES });
    expect(t.commit.undoState().private).toBeUndefined();
    expect(labels(t).undo).toHaveLength(1);
  });

  it('the last private window closes in the middle of an undo over several steps', async () => {
    const { t, n, p } = await open();
    await closed(t, 8);
    await rename(t, n.window, 'normal');
    for (const name of ['one', 'two', 'three']) await rename(t, p.window, `secret ${name}`);
    const through = idAt(t, 2, 'private');
    const run = t.fromView({ type: 'undo', area: 'private', through });
    const closes = closed(t, 7);
    await Promise.all([run, closes]);
    await grace(t);
    expect(privateWindows(t)).toEqual([]);
    expect(t.commit.undoState().private).toBeUndefined();
    expect(held(t)).not.toContain('secret');
    expect(nameOf(t, n.window)).toBe('normal');
    expect(labels(t).undo).toEqual([texts.background.renamed('normal')]);
  });
});

describe('a list that changes between a step over the line and its undo', () => {
  const WORK = listId('work');
  const changes: [string, (t: TestBackground) => Promise<unknown>][] = [
    ['made private', (t) => t.lists.makePrivate(WORK, true)],
    [
      'made private and public again',
      async (t) => {
        await t.lists.makePrivate(WORK, true);
        await t.lists.makePrivate(WORK, false);
      },
    ],
    ['not loaded any more (as a locked one)', (t) => t.lists.setStatus(WORK, 'unloaded')],
    ['deleted', (t) => t.lists.deleteList(WORK)],
  ];

  it.each(changes)(
    '%s: nothing private stored, no entry twice, the private history as it was',
    async (_name, change) => {
      const t = await testBackground({
        lists: [LISTS[0]!, { id: WORK, name: 'Work', archiveSize: 50 }],
      });
      const n = await openWindow(t, 1);
      const p = await openWindow(t, 7, { incognito: true });
      fakeChrome(t);
      closesEmptied(t);
      await t.fromView({ type: 'move-to-list', nodeIds: [n.window], listId: WORK });
      await rename(t, p.window, 'secret');
      const [out, stays] = p.tabs as [NodeId, NodeId];
      const [into] = n.tabs as [NodeId];
      const move = { type: 'move', position: 'inside', ...YES } as const;
      await t.fromView({ ...move, nodeId: out, targetId: n.window });
      await t.fromView({ ...move, nodeId: into, targetId: p.window });
      const ownSteps = labels(t, 'private').undo;

      t.commit.enqueue(async () => void (await change(t)));
      await t.settle();
      const whole = async () => {
        await t.settle();
        const { tree } = t.state.sync;
        const reached = tree.descendantsOf(ROOT_ID).map(({ id }) => id);
        expect(new Set(reached).size).toBe(reached.length);
        expect(reached).toHaveLength(tree.map.size - 1);
        const isPrivate = (id: NodeId) => listOf(tree.map, id) === PRIVATE_LIST;
        const stored = (await t.store.loadNodes()).map(({ id }) => id);
        expect(stored.filter((id) => tree.get(id) && isPrivate(id))).toEqual([]);
        expect(isPrivate(stays)).toBe(true);
        expect(stored).not.toContain(stays);
        expect(JSON.stringify(await t.store.loadNodes())).not.toContain('secret');
      };
      await whole();
      expect(labels(t, 'private').undo).toEqual(ownSteps);
      for (const kind of ['undo', 'undo', 'redo', 'redo'] as const) {
        await t.fromView({ type: kind, leave: [PRIVATE_LIST, WORK] });
        await whole();
      }
      await t.fromView({ type: 'undo', area: 'private' });
      expect(nameOf(t, p.window)).toBeUndefined();
      await whole();
    },
  );
});

describe('what a change can have to do with the private windows', () => {
  const window = (id: NodeId, listId: ListId, chromeWindowId: number | null, more = {}) =>
    ({
      id,
      type: 'window',
      parentId: ROOT_ID,
      children: [],
      createdAt: 0,
      listId,
      chromeWindowId,
      ...more,
    }) as WindowNode;
  const now = new Map<NodeId, TreeNode>(
    [window('n', MAIN_LIST, 1), window('p', PRIVATE_LIST, 7)].map((node) => [node.id, node]),
  );
  const touches = (id: NodeId, before: TreeNode | null, list?: ListId) =>
    touchesPrivate(
      { previous: new Map([[id, before]]), lists: new Map(list ? [[id, list]] : []) },
      now,
    );

  it('nothing with a normal entry that only changed, all with the others', () => {
    expect(touches('n', window('n', MAIN_LIST, 1, { name: 'x' }), MAIN_LIST)).toBe(false);
    expect(touches('gone', window('gone', MAIN_LIST, null), MAIN_LIST)).toBe(false);
    expect(touches('p', window('p', PRIVATE_LIST, 7, { name: 'x' }), PRIVATE_LIST)).toBe(true);
    // Moved out of the private windows, or into them.
    expect(touches('n', window('n', PRIVATE_LIST, 1), PRIVATE_LIST)).toBe(true);
    expect(touches('p', window('p', MAIN_LIST, 7), MAIN_LIST)).toBe(true);
    // Its browser window is another now, it is new or back, its list is not known.
    expect(touches('n', window('n', MAIN_LIST, 2), MAIN_LIST)).toBe(true);
    expect(touches('n', null)).toBe(true);
    expect(touches('gone', window('gone', MAIN_LIST, null))).toBe(true);
  });
});

describe('what a step holds though only its parent moved', () => {
  /** Every entry with its place and what makes it up, but for what the browser decides. */
  const entries = (t: TestBackground, of: NodeId = ROOT_ID): string[] =>
    t.state.sync.tree.childrenOf(of).flatMap((n) => {
      const what = n.type === 'tab' ? n.url : n.type === 'note' ? n.text : n.type;
      return [`${of}/${n.id} ${what}`, ...entries(t, n.id)];
    });

  /**
   * Window 1 with an open tab that holds a saved tab with a note below it, a group of a saved
   * tab, and another open tab; a second normal window and a private one.
   */
  async function nested() {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const other = await openWindow(t, 2);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    closesEmptied(t);
    t.commit.enqueue(() => {
      const { tree } = t.state.sync;
      tree.insert(savedTab('below'), n.tabs[0]!);
      tree.insert({ id: 'note', type: 'note', text: 'a note' }, 'below');
      tree.insert(
        { id: 'g', type: 'group', chromeGroupId: null, title: 'G', color: 'red' },
        n.window,
      );
      tree.insert(savedTab('grouped'), 'g');
    });
    await t.settle();
    await rename(t, n.window, 'Work');
    return { t, n, other, p };
  }

  for (const whole of [false, true]) {
    it(`moved into a private window that closed, ${whole ? 'a whole window' : 'tab and group'}: all of it comes back`, async () => {
      const { t, n, p } = await nested();
      const before = entries(t, n.window);
      const ids = whole ? [n.window] : [n.tabs[0]!, 'g'];
      await t.fromView({
        type: 'batch',
        label: 'Moved',
        step: 'moved',
        messages: ids.map((nodeId) => ({
          type: 'move',
          nodeId,
          targetId: p.window,
          position: 'inside',
          ...YES,
        })),
      });
      expect(listOf(t.state.sync.tree.map, 'note')).toBe(PRIVATE_LIST);
      await closed(t, 7);
      expect(t.state.sync.tree.get('note')).toBeUndefined();
      // Only what was normal: nothing of the private window it went into.
      expect(held(t)).toContain('saved.example/grouped');
      expect(held(t)).not.toContain('example.com/7');

      await t.fromView({ type: 'undo' });
      expect(entries(t, n.window)).toEqual(before);
      for (const id of ['below', 'note', 'g', 'grouped']) {
        expect(listOf(t.state.sync.tree.map, id), id).toBe(MAIN_LIST);
      }
      await t.settle();
      const stored = new Set((await t.state.store.loadNodes()).map((node) => node.id));
      for (const id of ['below', 'note', 'g', 'grouped']) expect(stored, id).toContain(id);

      // Redo takes it away again as the closed window did, and undo brings all of it back.
      await t.fromView({ type: 'redo' });
      await t.fromView({ type: 'undo' });
      expect(entries(t, n.window)).toEqual(before);
    });
  }

  it('undone while the private window is open: nothing doubled, and what is elsewhere there by now comes back', async () => {
    const { t, n, p } = await nested();
    const q = await openWindow(t, 8, { incognito: true });
    const before = entries(t, n.window);
    const move = {
      type: 'move',
      nodeId: n.tabs[0]!,
      targetId: p.window,
      position: 'inside',
      ...YES,
    } as const;
    await t.fromView(move);
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(entries(t, n.window)).toEqual(before);
    await t.fromView({ type: 'redo' });
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(entries(t, n.window)).toEqual(before);

    await t.fromView(move);
    t.commit.enqueue(() => t.state.sync.tree.move('note', q.window));
    await t.settle();
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    // Left there, it would go with that private window.
    expect(entries(t, n.window)).toEqual(before);
  });

  it('a private tab moved out, undone, its window closed: redo brings what is below it too', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    closesEmptied(t);
    const tab = p.tabs[0]!;
    t.commit.enqueue(() => void t.state.sync.tree.insert(savedTab('below'), tab));
    await t.settle();
    await t.fromView({ type: 'move', nodeId: tab, targetId: n.window, position: 'inside', ...YES });
    expect(listOf(t.state.sync.tree.map, 'below')).toBe(MAIN_LIST);
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(listOf(t.state.sync.tree.map, 'below')).toBe(PRIVATE_LIST);
    await closed(t, 7);
    await t.fromView({ type: 'redo' });
    expect(t.state.sync.tree.get('below')?.parentId).toBe(tab);
    expect(listOf(t.state.sync.tree.map, 'below')).toBe(MAIN_LIST);
  });

  // Elsewhere what is below stays in the tree where its parent went, or goes with a step that
  // records every entry it deletes; so undo of the steps in their order brings all of it back.
  const actions: Record<string, (n: NodeId, other: NodeId, tab: NodeId) => FromViewMessage[]> = {
    'deleting a tab': (_n, _other, tab) => [{ type: 'delete', nodeId: tab, withChildren: true }],
    'deleting a window': (n) => [{ type: 'delete', nodeId: n }],
    'merging saved windows, then deleting the target': (n, other) => [
      { type: 'move', nodeId: n, targetId: other, position: 'inside' },
      { type: 'delete', nodeId: other },
    ],
    'moving a saved tab, then deleting the target': (_n, other, tab) => [
      { type: 'move', nodeId: tab, targetId: other, position: 'inside' },
      { type: 'delete', nodeId: other },
    ],
    'moving to the archive, then clearing it': (n) => [
      { type: 'move-to-archive', nodeIds: [n] },
      { type: 'delete', nodeId: n },
    ],
    'moving to a private list, then deleting there': (n) => [
      { type: 'move-to-list', nodeIds: [n], listId: VAULT },
      { type: 'delete', nodeId: n },
    ],
  };
  for (const [name, messages] of Object.entries(actions)) {
    it(`${name}: undo brings back what is below too`, async () => {
      const { t, n, other } = await nested();
      if (name.includes(' saved ')) {
        // Undo of a delete opens a window that was open, with the saved tabs in it: open there
        // they no longer follow the entry they hang below. Saved ones show the steps alone.
        await rename(t, other.window, 'Other');
        await closed(t, 1);
        await closed(t, 2);
        await grace(t);
      }
      const before = entries(t);
      const steps = labels(t).undo.length;
      const all = messages(n.window, other.window, n.tabs[0]!);
      for (const message of all) {
        await t.fromView(message);
        await t.settle();
      }
      expect(entries(t)).not.toEqual(before);
      expect(labels(t).undo).toHaveLength(steps + all.length);
      while (labels(t).undo.length > steps) await t.fromView({ type: 'undo', leave: [VAULT] });
      await t.settle();
      expect(entries(t).sort()).toEqual([...before].sort());
    });
  }
});

describe('a move between normal and private that empties a window', () => {
  for (const [how, tabs, name, note] of [
    ['its only tab', 1, '', false],
    ['its only tab, named', 1, 'Work', false],
    ['its only open tab, beside a note', 1, 'Work', true],
    ['both tabs at once', 2, '', false],
  ] as const) {
    it(`into a private window, ${how}: one step, and one undo brings it back`, async () => {
      const t = await testBackground({ lists: LISTS });
      const n = await openWindow(t, 1, { tabs });
      const p = await openWindow(t, 7, { incognito: true });
      if (name) await rename(t, n.window, name);
      if (note) {
        t.commit.enqueue(
          () => void t.state.sync.tree.insert({ id: 'note', type: 'note', text: 'a' }, n.window),
        );
        await t.settle();
      }
      const inside = [...n.tabs, ...(note ? ['note'] : [])];
      fakeChrome(t);
      closesEmptied(t);
      const steps = labels(t).undo.length;
      await t.fromView({
        type: 'batch',
        label: 'Moved',
        step: 'moved',
        messages: n.tabs.map((nodeId) => ({
          type: 'move',
          nodeId,
          targetId: p.window,
          position: 'inside',
          ...YES,
        })),
      });
      await grace(t);
      expect(labels(t).undo).toHaveLength(steps + 1);
      await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
      await grace(t);
      expect(t.state.sync.tree.childrenOf(n.window).map(({ id }) => id)).toEqual(inside);
      expect(t.state.sync.tree.hasOpen(n.window)).toBe(true);
      expect(t.browserModel.windows.size).toBe(2);
      // Redo empties it again: also no step, so undo still takes back the move.
      await t.fromView({ type: 'redo' });
      await grace(t);
      expect(labels(t)).toMatchObject({ redo: [] });
      expect(labels(t).undo).toHaveLength(steps + 1);
      await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
      expect(t.state.sync.tree.childrenOf(n.window).map(({ id }) => id)).toEqual(inside);
    });
  }

  it('out of a private window: one step too', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true, tabs: 1 });
    fakeChrome(t);
    closesEmptied(t);
    await t.fromView({
      type: 'move',
      nodeId: p.tabs[0]!,
      targetId: n.window,
      position: 'inside',
      ...YES,
    });
    await grace(t);
    expect(labels(t).undo).toHaveLength(1);
    expect(t.state.sync.tree.get(p.window)).toBeUndefined();
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    await grace(t);
    expect(labels(t)).toMatchObject({ undo: [] });
    expect(t.state.sync.tree.get(p.tabs[0]!)?.parentId).toBe(p.window);
  });

  it('refused: the window stays, and closed later it is a step as any', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1, { tabs: 1 });
    const p = await openWindow(t, 7, { incognito: true });
    await rename(t, n.window, 'Work');
    fakeChrome(t);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(browser.tabs.create).mockRejectedValue(new Error('No'));
    await t.fromView({
      type: 'move',
      nodeId: n.tabs[0]!,
      targetId: p.window,
      position: 'inside',
      ...YES,
    });
    expect(t.state.sync.tree.get(n.tabs[0]!)?.parentId).toBe(n.window);
    expect(t.state.movedAway.size).toBe(0);
    const steps = labels(t).undo.length;
    await closed(t, 1);
    await grace(t);
    expect(labels(t).undo).toHaveLength(steps + 1);
  });

  it('a page that keeps its tab open: the window closed later is a step as any', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1, { tabs: 1 });
    const p = await openWindow(t, 7, { incognito: true });
    await rename(t, n.window, 'Work');
    fakeChrome(t);
    vi.mocked(browser.tabs.remove).mockResolvedValue(undefined);
    await t.fromView({
      type: 'move',
      nodeId: n.tabs[0]!,
      targetId: p.window,
      position: 'inside',
      ...YES,
    });
    // The page asked before closing, and the user stayed: a tab of the window again.
    t.events.tabUpdated(11, { title: 'Still here' }, t.browserModel.tab(11)!);
    await t.settle();
    expect(t.state.sync.tree.hasOpen(n.window)).toBe(true);
    const steps = labels(t).undo.length;
    await closed(t, 1);
    await grace(t);
    expect(labels(t).undo).toHaveLength(steps + 1);
  });
});

describe('nested tabs of a private window', () => {
  /** A normal window, and a private one of a tab, two levels nested below it, and another. */
  async function nested() {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true, tabs: 4 });
    fakeChrome(t);
    closesEmptied(t);
    const [top, below, lowest] = p.tabs as [NodeId, NodeId, NodeId];
    t.commit.enqueue(() => {
      t.state.sync.tree.move(below, top);
      t.state.sync.tree.move(lowest, below);
    });
    await t.settle();
    await rename(t, n.window, 'Work');
    return { t, n, p, top, below, lowest };
  }
  type Nested = Awaited<ReturnType<typeof nested>>;
  const PRIVATE_PAGE = /example\.com\/7\d/;

  const ways: Record<string, (at: Nested) => FromViewMessage> = {
    'the window deleted': ({ p }) => ({ type: 'delete', nodeId: p.window }),
    'the window closed': ({ p }) => ({ type: 'save-close', nodeId: p.window }),
    'the tab deleted with its child tabs': ({ top }) => ({
      type: 'delete',
      nodeId: top,
      withChildren: true,
    }),
    'the tab closed': ({ top }) => ({ type: 'save-close', nodeId: top }),
    'the lowest tab deleted': ({ lowest }) => ({ type: 'delete', nodeId: lowest }),
  };
  for (const [name, message] of Object.entries(ways)) {
    it(`${name}, the window gone: no step holds them, undo and redo store none`, async () => {
      const at = await nested();
      const { t } = at;
      await t.fromView(message(at));
      await t.settle();
      if (t.browserModel.windows.has(7)) await closed(t, 7);
      else t.events.windowRemoved(7);
      await grace(t);
      expect(held(t)).not.toMatch(PRIVATE_PAGE);
      expect(labels(t).undo).toEqual(['Renamed: “Work”']);
      for (const type of ['undo', 'redo'] as const) {
        await t.fromView({ type, leave: [PRIVATE_LIST] });
        await t.settle();
        expect(JSON.stringify([...t.state.sync.tree.map.values()])).not.toMatch(PRIVATE_PAGE);
        expect(JSON.stringify(await t.state.store.loadNodes())).not.toMatch(PRIVATE_PAGE);
      }
    });
  }

  it('deleted and undone while the window is open: back below each other, still private', async () => {
    const { t, p, top, below, lowest } = await nested();
    await t.fromView({ type: 'delete', nodeId: top, withChildren: true });
    await t.fromView({ type: 'undo', area: 'private', leave: [PRIVATE_LIST] });
    const parents = [top, below, lowest].map((id) => t.state.sync.tree.get(id)?.parentId);
    expect(parents).toEqual([p.window, top, below]);
    expect(listOf(t.state.sync.tree.map, lowest)).toBe(PRIVATE_LIST);
    expect(JSON.stringify(await t.state.store.loadNodes())).not.toMatch(PRIVATE_PAGE);
  });

  it('put into a normal window by a change without leave: back to the private list, not stored', async () => {
    const { t, n, p, lowest } = await nested();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const node = t.state.sync.tree.get(lowest) as TabNode;
    t.commit.enqueue(() => {
      t.state.sync.tree.remove(p.window);
      t.state.sync.tree.insert(node, n.window);
    });
    await t.settle();
    expect(listOf(t.state.sync.tree.map, lowest)).toBe(PRIVATE_LIST);
    expect(JSON.stringify(await t.state.store.loadNodes())).not.toMatch(PRIVATE_PAGE);
  });

  it('open normal tabs nested below a tab moved in, the window closed: undo brings all back', async () => {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1, { tabs: 4 });
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    closesEmptied(t);
    const [top, below, lowest] = n.tabs as [NodeId, NodeId, NodeId];
    t.commit.enqueue(() => {
      t.state.sync.tree.move(below, top);
      t.state.sync.tree.move(lowest, below);
    });
    await t.settle();
    await t.fromView({ type: 'move', nodeId: top, targetId: p.window, position: 'inside', ...YES });
    expect(listOf(t.state.sync.tree.map, lowest)).toBe(PRIVATE_LIST);
    await closed(t, 7);
    await t.fromView({ type: 'undo' });
    const parents = [top, below, lowest].map((id) => t.state.sync.tree.get(id)?.parentId);
    expect(parents).toEqual([n.window, top, below]);
    expect(listOf(t.state.sync.tree.map, lowest)).toBe(MAIN_LIST);
  });
});

describe('nested tabs of a whole window moved', () => {
  /** A window's three tabs nested below each other, with saved a > b > c below the lowest. */
  async function nest(of: 'normal' | 'private') {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1, { tabs: 3 });
    const p = await openWindow(t, 7, { incognito: true, tabs: 3 });
    fakeChrome(t);
    closesEmptied(t);
    const { window, tabs } = of === 'normal' ? n : p;
    t.commit.enqueue(() => {
      const { tree } = t.state.sync;
      tree.move(tabs[1]!, tabs[0]!);
      tree.move(tabs[2]!, tabs[1]!);
      tree.insert(savedTab('a'), tabs[2]!);
      tree.insert(savedTab('b'), 'a');
      tree.insert(savedTab('c'), 'b');
      tree.insert(savedTab('top'), window);
      tree.insert(savedTab('under'), 'top');
    });
    await t.settle();
    return { t, n, p, ids: [...tabs, 'a', 'b', 'c', 'top', 'under'] };
  }
  const place = (t: TestBackground, ids: readonly NodeId[]) =>
    ids.map((id) => [t.state.sync.tree.get(id)?.parentId, listOf(t.state.sync.tree.map, id)]);
  const stored = async (t: TestBackground) => {
    await t.settle();
    return (await t.state.store.loadNodes()).map((node) => node.id);
  };
  const closeAllPrivate = async (t: TestBackground) => {
    for (const [id, window] of [...t.browserModel.windows]) {
      if (window.incognito) await closed(t, id);
    }
    await grace(t);
  };
  const cases = (['after', 'inside'] as const).flatMap((position) =>
    [false, true].map((close) => ({ position, close })),
  );

  it.each(cases)(
    'a normal one $position a private one, closed: $close; undo brings all back as normal',
    async ({ position, close }) => {
      const { t, n, p, ids } = await nest('normal');
      const before = place(t, ids);
      const move = { type: 'move', nodeId: n.window, targetId: p.window, position } as const;
      await t.fromView({ ...move, ...YES });
      expect(place(t, ids).every(([, list]) => list === PRIVATE_LIST)).toBe(true);
      if (close) await closeAllPrivate(t);
      await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
      expect(place(t, ids)).toEqual(before);
      expect(await stored(t)).toEqual(expect.arrayContaining(ids));
    },
  );

  it.each(cases)(
    'a private one $position a normal one, undone, closed: $close; all private again',
    async ({ position, close }) => {
      const { t, n, p, ids } = await nest('private');
      const before = place(t, ids);
      const move = { type: 'move', nodeId: p.window, targetId: n.window, position } as const;
      await t.fromView({ ...move, ...YES });
      expect(place(t, ids).every(([, list]) => list === MAIN_LIST)).toBe(true);
      await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
      expect(place(t, ids)).toEqual(before);
      const none = async () => (await stored(t)).filter((id) => ids.includes(id));
      expect(await none()).toEqual([]);
      if (!close) return;
      await closeAllPrivate(t);
      await t.fromView({ type: 'redo' });
      await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
      const lists = place(t, ids).filter(([parent]) => parent !== undefined);
      expect(lists.every(([, list]) => list === PRIVATE_LIST)).toBe(true);
      expect(await none()).toEqual([]);
    },
  );
});

describe('what changed in the private windows since the step', () => {
  /** A saved normal tab `mine` with `child` below it, moved into the private window 7. */
  async function movedIn() {
    const t = await testBackground({ lists: LISTS });
    const n = await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    closesEmptied(t);
    t.commit.enqueue(() => {
      t.state.sync.tree.insert(savedTab('mine'), n.window);
      t.state.sync.tree.insert(savedTab('child'), 'mine');
    });
    await t.settle();
    const move = { type: 'move', nodeId: 'mine', targetId: p.window, position: 'inside' } as const;
    await t.fromView({ ...move, ...YES });
    return { t, n, p };
  }

  it('a private tab put below a normal one there stays private when that one goes back', async () => {
    const { t, n, p } = await movedIn();
    t.commit.enqueue(() => {
      t.state.sync.tree.move(p.tabs[0]!, 'mine');
      t.state.sync.tree.insert(savedTab('secret'), 'mine');
    });
    await t.settle();
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    const { tree } = t.state.sync;
    expect(tree.get('mine')?.parentId).toBe(n.window);
    expect(tree.get(p.tabs[0]!)?.parentId).toBe(p.window);
    await t.settle();
    const stored = JSON.stringify(await t.state.store.loadNodes());
    expect(tree.get('secret')?.parentId).toBe(p.window);
    expect(stored).toContain('mine');
    expect(stored).not.toContain('secret');
    expect(stored).not.toContain('example.com/71');
  });

  it('a normal tab opened in a window that was private stays normal when that goes back', async () => {
    const t = await testBackground({ lists: LISTS });
    await openWindow(t, 1);
    const p = await openWindow(t, 7, { incognito: true });
    fakeChrome(t);
    closesEmptied(t);
    t.commit.enqueue(() => void t.state.sync.tree.insert(savedTab('below'), p.tabs[0]!));
    await t.settle();
    await t.fromView({ type: 'move-to-list', nodeIds: [p.window], listId: MAIN_LIST, ...YES });
    const { tree } = t.state.sync;
    const windowId = (tree.get(p.window) as WindowNode).chromeWindowId!;
    t.events.tabCreated(t.browserModel.addTab(windowId, 99, 'https://example.com/new'));
    await t.settle();
    const added = t.state.sync.nodeOfTab(99)!.id;
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(listOf(tree.map, p.window)).toBe(PRIVATE_LIST);
    expect(tree.get('below')?.parentId).toBe(p.tabs[0]);
    expect(listOf(tree.map, added)).toBe(MAIN_LIST);
    await t.settle();
    const stored = (await t.state.store.loadNodes()).map((node) => node.id);
    expect(stored).toContain(added);
    expect(stored).not.toContain('below');
  });

  it.each([[], [PRIVATE_LIST]].map((leave) => ({ leave })))(
    'one opened elsewhere there comes back without the page visited there, after a yes ($leave)',
    async ({ leave }) => {
      const { t, p } = await movedIn();
      const q = await openWindow(t, 8, { incognito: true });
      await t.fromView({ type: 'move', nodeId: 'child', targetId: q.window, position: 'inside' });
      await t.fromView({ type: 'restore', nodeId: 'child' });
      const { tree } = t.state.sync;
      const tabId = (tree.get('child') as TabNode).chromeTabId!;
      const page = { url: 'https://secret.example/', title: 'Secret' };
      Object.assign(
        t.browserModel.windows.get(8)!.tabs.find(({ id }) => id === tabId)!,
        page,
      );
      t.events.tabUpdated(tabId, page, t.browserModel.tab(tabId)!);
      await t.settle();
      await closed(t, 7);
      await grace(t);
      expect(tree.get(p.window)).toBeUndefined();
      while (!t.commit.latest('undo')!.previous.has('mine')) {
        await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
      }
      // What it takes out of the other private window is asked about: its tab closes there.
      expect(t.commit.undoState().undo[0]?.leaves).toEqual([PRIVATE_LIST]);
      await t.fromView({ type: 'undo', leave });
      await t.settle();
      const child = tree.get('child') as TabNode;
      if (leave.length === 0) {
        expect(listOf(tree.map, 'child')).toBe(PRIVATE_LIST);
        expect(child.chromeTabId).toBe(tabId);
      } else {
        expect(child).toMatchObject({ parentId: 'mine', url: savedTab('child').url });
        expect(t.browserModel.tab(tabId)).toBeUndefined();
      }
      expect(JSON.stringify(await t.state.store.loadNodes())).not.toMatch(/secret/i);
    },
  );

  it('one opened there goes back too, and does not go with the private window', async () => {
    const { t, n, p } = await movedIn();
    await t.fromView({ type: 'restore', nodeId: 'child' });
    expect(t.browserModel.windows.get(7)!.tabs).toHaveLength(3);
    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    expect(t.browserModel.windows.get(7)!.tabs).toHaveLength(2);
    if (t.browserModel.windows.has(7)) await closed(t, 7);
    await grace(t);
    expect(t.state.sync.tree.get(p.window)).toBeUndefined();
    expect(t.state.sync.tree.get('mine')?.parentId).toBe(n.window);
    expect(t.state.sync.tree.get('child')?.parentId).toBe('mine');
  });
});

it('a private tab the browser closes: its step tells the private list of the name', async () => {
  const t = await testBackground({ lists: LISTS });
  await openWindow(t, 7, { incognito: true });
  fakeChrome(t);
  t.browserModel.removeTab(72);
  t.events.tabRemoved(72, { windowId: 7, isWindowClosing: false });
  await t.settle();
  expect(t.commit.latest('undo', 'private')?.labelLists).toEqual([PRIVATE_LIST]);
});

it('an entry that came and went within a step is no part of it', async () => {
  const t = await testBackground({ lists: LISTS });
  const n = await openWindow(t, 1);
  t.commit.enqueue(() => {
    t.state.sync.tree.insert(savedTab('moment'), n.window);
    t.state.sync.tree.remove('moment');
    t.state.sync.tree.update<WindowNode>(n.window, { name: 'Work' });
    return { label: 'step' };
  });
  await t.settle();
  const step = t.commit.latest('undo')!;
  expect([...step.previous.keys(), ...step.nodesAfter.keys()]).not.toContain('moment');
});

it('a private window moved out and open as a normal one: that one is not the private window', () => {
  const window = { id: 'w', type: 'window', parentId: ROOT_ID, children: [], createdAt: 0 };
  const now = new Map([['w', { ...window, chromeWindowId: 52, listId: MAIN_LIST } as TreeNode]]);
  const tab = { ...savedTab('x'), parentId: 'w', children: [] } as TreeNode;
  const lists = new Map([['x', PRIVATE_LIST]]);
  const parts = privatePartsOf({ previous: new Map([['x', tab]]), lists }, now);
  expect([...parts!.windows]).toEqual([['w', null]]);
});

describe('the history a step goes to', () => {
  const window = (id: NodeId, listId: ListId) =>
    ({ id, type: 'window', parentId: ROOT_ID, children: [], createdAt: 0, listId }) as never;
  const top = (children: NodeId[]) =>
    ({ id: ROOT_ID, type: 'root', parentId: null, children }) as TreeNode;
  const now = new Map<NodeId, TreeNode>([
    ['n', window('n', MAIN_LIST)],
    ['v', window('v', VAULT)],
    ['p', window('p', PRIVATE_LIST)],
    ['q', window('q', PRIVATE_LIST)],
  ]);
  /** A step that changed these entries, or the order of the windows, and whose label names these. */
  const area = (
    changed: Record<NodeId, ListId>,
    { order, labelLists }: { order?: [NodeId[], NodeId[]]; labelLists?: ListId[] } = {},
  ) => {
    const lists = new Map(Object.entries(changed)) as Map<NodeId, ListId>;
    const previous = new Map<NodeId, TreeNode | null>(
      [...lists.keys()].map((id) => [id, now.get(id) ?? null]),
    );
    if (order) previous.set(ROOT_ID, top(order[0]));
    const nodesAfter = new Map<NodeId, TreeNode | null>(order ? [[ROOT_ID, top(order[1])]] : []);
    return areaOf({ previous, nodesAfter, lists, listsAfter: lists, labelLists }, now);
  };

  it('is the private one only for private windows alone', () => {
    expect(area({ p: PRIVATE_LIST })).toBe('private');
    expect(area({ p: PRIVATE_LIST, q: PRIVATE_LIST })).toBe('private');
    expect(area({ n: MAIN_LIST })).toBe('normal');
    expect(area({ p: PRIVATE_LIST, n: MAIN_LIST })).toBe('normal');
    // A private list is no private window.
    expect(area({ v: VAULT })).toBe('normal');
    // Also by what its label names.
    expect(area({ p: PRIVATE_LIST }, { labelLists: [MAIN_LIST] })).toBe('normal');
  });

  it('for the order of the windows, by which of them changed places', () => {
    const order = (before: string, after: string): [NodeId[], NodeId[]] => [
      before.split(' '),
      after.split(' '),
    ];
    expect(area({}, { order: order('n v p q', 'n v q p') })).toBe('private');
    expect(area({}, { order: order('n v p q', 'v n p q') })).toBe('normal');
    expect(area({}, { order: order('n v p', 'n v p') })).toBe('normal');
    // A private one gone from there, and one that nothing is known of.
    expect(area({ gone: PRIVATE_LIST }, { order: order('n gone p', 'n p') })).toBe('private');
    expect(area({ p: PRIVATE_LIST }, { order: order('n x p', 'n p') })).toBe('normal');
  });
});

describe('an entry whose list cannot be told', () => {
  const at = (id: NodeId, parentId: NodeId, listId?: ListId) =>
    ({
      id,
      type: 'window',
      parentId,
      children: [],
      chromeWindowId: 7,
      createdAt: 0,
      listId,
    }) as TreeNode;
  const orphan = { ...at('o', 'nowhere'), type: 'tab', chromeTabId: null } as unknown as TreeNode;
  const isPrivate = (list: ListId) => list === PRIVATE_LIST || list === VAULT;
  const changes = (...lists: ListId[]) => ({
    previous: new Map(
      [orphan, ...lists.map((list, i) => at(`w${i}`, ROOT_ID, list))].map((n) => [n.id, n]),
    ),
    lists: new Map(lists.map((list, i) => [`w${i}`, list] as const)),
  });
  const none = new Map<NodeId, TreeNode>();

  it('counts as of the private windows, else of the private list, the step touches', () => {
    const noted = (...lists: ListId[]) => listsNoted(changes(...lists), none, isPrivate).get('o');
    expect(noted(MAIN_LIST, VAULT, PRIVATE_LIST)).toBe(PRIVATE_LIST);
    expect(noted(MAIN_LIST, VAULT)).toBe(VAULT);
    // Nothing private near it: left to where undo puts every entry without a list.
    expect(noted(MAIN_LIST)).toBeUndefined();
  });

  it('goes with the private windows of the step', () => {
    const of = changes(MAIN_LIST, PRIVATE_LIST);
    const parts = privatePartsOf({ ...of, lists: listsNoted(of, none, isPrivate) }, none);
    expect(parts?.entries.get('o')).toEqual(['w1']);
  });
});
