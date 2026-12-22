/**
 * The steps about private windows: they go with their window, count for themselves, and stay
 * where they took something out of or into a private window (`private-steps.ts`). Through the
 * real queue, lists and handlers against a fake browser.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { t as texts } from '../i18n';
import type { ToViewMessage } from '../messages';
import type { ListInfo } from '../tree/lists';
import { listOf } from '../tree/lists';
import { listId } from '../tree/test-tree';
import { MAIN_LIST, PRIVATE_LIST, type NodeId, type WindowNode } from '../tree/types';
import { PRIVATE_STEPS_KEPT, UNDO_STEPS_KEPT } from '../undo-history';
import { testBackground, type TestBackground } from './test-background';
import { closesEmptied, fakeChrome, openWindow } from './test-chrome';

const VAULT = listId('vault');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, archiveSize: 50 },
];

/** The user's yes to a move between private and normal windows. */
const YES = { reopen: true, leave: true };

const labels = (t: TestBackground) => {
  const state = t.commit.undoState();
  return { undo: state.undo.map((s) => s.label), redo: state.redo.map((s) => s.label) };
};
/** The id of a step to undo, as the views know it: 0 for the latest. */
const idAt = (t: TestBackground, at: number) => t.commit.undoState().undo[at]!.id;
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

/** Everything the steps, the views and the session's memory hold, as text. */
const held = (t: TestBackground) =>
  JSON.stringify([
    ...['undo', 'redo'].flatMap((kind) =>
      t.commit
        .stepsOf(kind as 'undo' | 'redo')
        .map((step) => [step.label, [...step.previous], [...step.nodesAfter]]),
    ),
    t.views.filter((m: ToViewMessage) => m.type === 'undo-state').at(-1),
    t.session.at(-1),
  ]);

afterEach(() => vi.restoreAllMocks());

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
    await t.fromView({ type: 'undo' });
    expect(labels(t).redo).toEqual([texts.background.renamed('secret two')]);
    t.views.length = 0;

    await closed(t, 7);
    const left = {
      undo: [texts.background.renamed('other'), texts.background.renamed('normal')],
      redo: [],
    };
    expect(labels(t)).toEqual(left);
    const told = t.views.filter((m: ToViewMessage) => m.type === 'undo-state').at(-1);
    expect(told).toMatchObject({ undo: [{ label: left.undo[0] }, { label: left.undo[1] }] });
    expect(held(t)).not.toContain('secret');
    expect(held(t)).not.toContain('example.com/71');

    // Undo goes on with what is left.
    await t.fromView({ type: 'undo', through: idAt(t, 1) });
    expect(nameOf(t, q.window)).toBeUndefined();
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
    expect(labels(t).undo).toHaveLength(1);
    await t.fromView({ type: 'undo' });
    expect(t.state.sync.tree.get(p.tabs[1]!)?.parentId).toBe(p.window);
    expect(t.browserModel.windows.get(7)!.tabs).toHaveLength(2);

    await closed(t, 7);
    expect(labels(t)).toEqual({ undo: [], redo: [] });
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
    expect(labels(t).undo[0]).toContain('secret');
    expect(labels(t).undo).toHaveLength(2);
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
    // The view shows d, secret, c, b; the user clicks c.
    const [c, secret] = [idAt(t, 2), idAt(t, 1)];
    await closed(t, 7);
    // The private step itself: gone, and nothing is taken in its place.
    t.views.length = 0;
    await t.fromView({ type: 'undo', through: secret });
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
        expect(labels(t).undo).toHaveLength(1);
        await closed(t, 8);
        await t.fromView({ type: 'undo' });
        expect(t.state.sync.tree.get(n.tabs[0]!)?.parentId).toBe(n.window);
        vi.restoreAllMocks();
      }
    }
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
    // No step, as within the private windows; only the normal tab is left in the first.
    await t.fromView({ type: 'move', nodeId: p.tabs[0]!, targetId: q.window, position: 'inside' });
    expect(labels(t).undo).toHaveLength(4);

    // Two chosen: the tab back out, which closes the window and takes its rename along.
    await t.fromView({ type: 'undo', through: idAt(t, 1), leave: [PRIVATE_LIST] });
    expect(t.state.sync.tree.get(p.window)).toBeUndefined();
    expect(nameOf(t, n.window)).toBe('two');
    expect(labels(t).undo).toHaveLength(2);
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
    for (let i = 0; i < PRIVATE_STEPS_KEPT; i++) await rename(t, p.window, `p${i}`);
    expect(labels(t).undo).toHaveLength(1 + PRIVATE_STEPS_KEPT);
    expect(labels(t).undo.at(-1)).toBe(texts.background.renamed('first normal'));
    expect(labels(t).undo).not.toContain(texts.background.renamed('first private'));

    for (let i = 0; i < UNDO_STEPS_KEPT; i++) await rename(t, n.window, `n${i}`);
    expect(labels(t).undo).toHaveLength(UNDO_STEPS_KEPT + PRIVATE_STEPS_KEPT);
    expect(labels(t).undo).not.toContain(texts.background.renamed('first normal'));
    expect(labels(t).undo.at(-1)).toBe(texts.background.renamed('p0'));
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
});
