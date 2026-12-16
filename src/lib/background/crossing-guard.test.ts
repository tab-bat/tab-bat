/**
 * The guard of every save (`Commit.flush`) through the real queue, lists, actions and
 * handlers (see `test-background.ts`): the paths that may move entries between private and
 * normal do so, every other change that would is put back.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ListInfo } from '../tree/lists';
import { listOf } from '../tree/lists';
import {
  MAIN_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TabNode,
  type WindowNode,
} from '../tree/types';
import { generateKey } from '../sync/format';
import { keyStore } from '../sync/keystore';
import { listId } from '../tree/test-tree';
import { t as texts } from '../i18n';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const VAULT = listId('vault');
const DIARY = listId('diary');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  // A private list whose windows are normal windows.
  { id: VAULT, name: 'Vault', private: true, archiveSize: 50 },
  // A private list whose windows are private windows.
  { id: DIARY, name: 'Diary', private: true, openPrivately: true, archiveSize: 50 },
];

afterEach(() => vi.restoreAllMocks());

/** A saved window with one tab, straight into the tree and saved. */
async function savedWindow(t: Background, id: NodeId, listId: ListId): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId }, ROOT_ID);
    tree.insert(
      {
        id: `${id}-tab`,
        type: 'tab',
        chromeTabId: null,
        url: `https://example.com/${id}`,
        title: id,
        pinned: false,
        active: false,
      },
      id,
    );
  });
  await t.settle();
}

/** An open normal window with tabs, as the browser's events bring it. */
async function openWindow(t: Background, windowId: number, tabIds: number[]): Promise<NodeId> {
  t.browserModel.open(windowId, false);
  t.events.windowCreated({ id: windowId, incognito: false });
  for (const tabId of tabIds) {
    t.events.tabCreated(t.browserModel.addTab(windowId, tabId, `https://example.com/${tabId}`));
  }
  await t.settle();
  return t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n) => n.type === 'window' && n.chromeWindowId === windowId)!.id;
}

const listNow = (t: Background, id: NodeId) => listOf(t.state.sync.tree.map, id);
const refused = (t: Background) => t.logged.filter((entry) => entry.kind === 'crossing-refused');

describe('the paths that may cross between private and normal', () => {
  it("the user's move out of a private list with normal windows, and its undo and redo", async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'w', VAULT);
    await t.fromView({ type: 'move-to-list', nodeIds: ['w'], listId: MAIN_LIST, leave: true });
    expect(listNow(t, 'w')).toBe(MAIN_LIST);
    await t.fromView({ type: 'undo' });
    expect(listNow(t, 'w')).toBe(VAULT);
    // Redo takes it out of the private list again: as any move, only with the user's yes.
    expect(t.commit.undoState().redo[0]).toMatchObject({ leaves: [VAULT] });
    await t.fromView({ type: 'redo' });
    expect(listNow(t, 'w')).toBe(VAULT);
    await t.fromView({ type: 'redo', leave: [VAULT] });
    expect(listNow(t, 'w')).toBe(MAIN_LIST);
    expect((await t.store.loadNodes()).find((n) => n.id === 'w')?.listId).toBe(MAIN_LIST);
    expect(refused(t)).toEqual([]);
  });

  it("the user's drag into a private list", async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'v', VAULT);
    await savedWindow(t, 'm', MAIN_LIST);
    await t.fromView({ type: 'move', nodeId: 'm-tab', targetId: 'v-tab', position: 'after' });
    expect(listNow(t, 'm-tab')).toBe(VAULT);
    expect(refused(t)).toEqual([]);
  });

  it('the confirmed move between private and normal windows, and only that', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'd', DIARY);
    // Not confirmed: nothing moves.
    await t.fromView({ type: 'move-to-list', nodeIds: ['d'], listId: MAIN_LIST });
    expect(listNow(t, 'd')).toBe(DIARY);
    // Confirmed as a reload only: it leaves the private list without the user's yes to that.
    await t.fromView({ type: 'move-to-list', nodeIds: ['d'], listId: MAIN_LIST, reopen: true });
    expect(listNow(t, 'd')).toBe(DIARY);
    await t.fromView({
      type: 'move-to-list',
      nodeIds: ['d'],
      listId: MAIN_LIST,
      reopen: true,
      leave: true,
    });
    expect(listNow(t, 'd')).toBe(MAIN_LIST);
    expect(refused(t)).toEqual([]);
  });

  it('"take the open windows into this list" into a private list', async () => {
    const t = await testBackground({ lists: LISTS });
    const w = await openWindow(t, 1, [10]);
    await t.lists.handleMessage({ type: 'lists-take-open', listId: VAULT });
    await t.settle();
    expect(listNow(t, w)).toBe(VAULT);
    expect(refused(t)).toEqual([]);
  });

  it('a tab the user drags in the browser from a window of a normal list to one of a private list', async () => {
    const t = await testBackground({ lists: LISTS });
    const m = await openWindow(t, 1, [10, 11]);
    const v = await openWindow(t, 2, [20]);
    await t.lists.handleMessage({ type: 'lists-take-open', listId: VAULT });
    await t.settle();
    // Only window 2 should be in the vault for this test: window 1 back by the user's move.
    await t.fromView({ type: 'move-to-list', nodeIds: [m], listId: MAIN_LIST, leave: true });
    expect([listNow(t, m), listNow(t, v)]).toEqual([MAIN_LIST, VAULT]);

    const moved = t.browserModel.windows.get(1)!.tabs.pop()!;
    t.browserModel.windows.get(2)!.tabs.push({ ...moved, windowId: 2 });
    t.events.tabAttached(11, { newWindowId: 2, newPosition: 1 });
    await t.settle();
    expect(listNow(t, t.state.sync.nodeOfTab(11)!.id)).toBe(VAULT);
    expect(refused(t)).toEqual([]);
  });
});

describe("leaving a private list needs the user's yes", () => {
  it('a move, a move to the end of a list and a copy out of a private list: only with `leave`', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'v', VAULT);
    await savedWindow(t, 'm', MAIN_LIST);
    const stored = async () => (await t.store.loadNodes()).map((n) => n.id).sort();
    const before = await stored();

    await t.fromView({ type: 'move', nodeId: 'v-tab', targetId: 'm-tab', position: 'after' });
    await t.fromView({ type: 'move-to-list', nodeIds: ['v'], listId: MAIN_LIST });
    await t.fromView({ type: 'move-to-list', nodeIds: ['v'], listId: MAIN_LIST, copy: true });
    await t.fromView({ type: 'copy', nodeId: 'v-tab', targetId: 'm-tab', position: 'after' });
    expect(listNow(t, 'v-tab')).toBe(VAULT);
    expect(t.state.sync.tree.descendantsOf('m')).toHaveLength(1);
    expect(t.state.sync.tree.root.children).toHaveLength(2);
    expect(await stored()).toEqual(before);

    await t.fromView({
      type: 'copy',
      nodeId: 'v-tab',
      targetId: 'm-tab',
      position: 'after',
      leave: true,
    });
    expect(t.state.sync.tree.descendantsOf('m')).toHaveLength(2);
    await t.fromView({
      type: 'move',
      nodeId: 'v-tab',
      targetId: 'm-tab',
      position: 'after',
      leave: true,
    });
    expect(listNow(t, 'v-tab')).toBe(MAIN_LIST);
  });

  it('out of one private list into another, and out of the private windows into a stored list', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'v', VAULT);
    await t.fromView({ type: 'move-to-list', nodeIds: ['v'], listId: DIARY, reopen: true });
    expect(listNow(t, 'v')).toBe(VAULT);
    // Within the list and into the private windows (kept nowhere): no such question.
    await savedWindow(t, 'v2', VAULT);
    await t.fromView({ type: 'move', nodeId: 'v2-tab', targetId: 'v-tab', position: 'after' });
    expect(t.state.sync.tree.descendantsOf('v')).toHaveLength(2);
  });
});

describe('undo keeps an entry in the list it is in now', () => {
  // An older step taken back after a window went into a private list: the window stays
  // in the private list; only what the step changed comes back. Undo itself keeps it there:
  // the guard has nothing to refuse.
  it('undo of a step from before "take the open windows" into a private list', async () => {
    const t = await testBackground({ lists: LISTS });
    const w = await openWindow(t, 1, [10]);
    await t.fromView({ type: 'rename', nodeId: w, name: 'Renamed' });
    await t.lists.handleMessage({ type: 'lists-take-open', listId: VAULT });
    await t.settle();
    expect(listNow(t, w)).toBe(VAULT);
    // A tab opened after the window went into the private list.
    t.events.tabCreated(t.browserModel.addTab(1, 11, 'https://example.com/after'));
    await t.settle();

    await t.fromView({ type: 'undo' });
    const node = t.state.sync.tree.get(w);
    expect(node?.type === 'window' && [node.name, node.listId]).toEqual([undefined, VAULT]);
    for (const tab of t.state.sync.tree.descendantsOf(w)) expect(listNow(t, tab.id)).toBe(VAULT);
    expect(t.state.sync.tree.descendantsOf(w)).toHaveLength(2);
    expect((await t.store.loadNodes()).find((n) => n.id === w)?.listId).toBe(VAULT);
    expect(refused(t)).toEqual([]);
  });

  it('undo of a step from before "take the open windows" into another normal list', async () => {
    const WORK = listId('work');
    const t = await testBackground({
      lists: [...LISTS, { id: WORK, name: 'Work', archiveSize: 50 }],
    });
    const w = await openWindow(t, 1, [10]);
    await t.fromView({ type: 'rename', nodeId: w, name: 'Renamed' });
    await t.lists.handleMessage({ type: 'lists-take-open', listId: WORK });
    await t.settle();
    await t.fromView({ type: 'undo' });
    const node = t.state.sync.tree.get(w);
    expect(node?.type === 'window' && [node.name, node.listId]).toEqual([undefined, WORK]);
  });

  it('a deleted tab whose window went into another list since comes back in its own list', async () => {
    const t = await testBackground({ lists: LISTS });
    const w = await openWindow(t, 1, [10]);
    await savedWindow(t, 'm', MAIN_LIST);
    // A saved tab of the open window, deleted.
    await t.fromView({ type: 'copy', nodeId: 'm-tab', targetId: w, position: 'inside' });
    const copy = t.state.sync.tree
      .descendantsOf(w)
      .find((n) => n.type === 'tab' && n.chromeTabId === null)!;
    await t.fromView({ type: 'delete', nodeId: copy.id });
    expect(t.state.sync.tree.get(copy.id)).toBeUndefined();
    await t.lists.handleMessage({ type: 'lists-take-open', listId: VAULT });
    await t.settle();
    expect(listNow(t, w)).toBe(VAULT);

    await t.fromView({ type: 'undo' });
    expect(t.state.sync.tree.get(copy.id)).toBeDefined();
    expect(listNow(t, copy.id)).toBe(MAIN_LIST);
    expect(listNow(t, w)).toBe(VAULT);
    expect(refused(t)).toEqual([]);
  });

  it("the step's own move between lists is still taken back", async () => {
    const WORK = listId('work');
    const t = await testBackground({
      lists: [...LISTS, { id: WORK, name: 'Work', archiveSize: 50 }],
    });
    await savedWindow(t, 'w', MAIN_LIST);
    await t.fromView({ type: 'move-to-list', nodeIds: ['w'], listId: WORK });
    await t.fromView({ type: 'undo' });
    expect(listNow(t, 'w')).toBe(MAIN_LIST);
    await t.fromView({ type: 'redo' });
    expect(listNow(t, 'w')).toBe(WORK);
  });
});

describe('undo and redo take back only what the step changed', () => {
  it('what came from elsewhere meanwhile stays, through undo and redo', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'w', MAIN_LIST);
    await t.fromView({ type: 'rename', nodeId: 'w', name: 'Renamed' });
    // As a sync round brings it: no step.
    const elsewhere = (change: () => void) => t.commit.enqueue(() => void change());
    elsewhere(() => t.state.sync.tree.update<TabNode>('w-tab', { note: 'from elsewhere' }));
    elsewhere(() => t.state.sync.tree.update<WindowNode>('w', { favoriteAt: 5 }));
    await t.settle();
    await t.fromView({ type: 'undo' });
    const node = () => t.state.sync.tree.require('w') as WindowNode;
    expect([node().name, node().favoriteAt]).toEqual([undefined, 5]);
    elsewhere(() => t.state.sync.tree.update<WindowNode>('w', { favoriteAt: 7 }));
    await t.settle();
    await t.fromView({ type: 'redo' });
    expect([node().name, node().favoriteAt]).toEqual(['Renamed', 7]);
    expect((t.state.sync.tree.require('w-tab') as TabNode).note).toBe('from elsewhere');
  });
});

describe('the clean-up looks again when it runs', () => {
  it('a window that got something since the dialog opened is not deleted as a whole', async () => {
    const t = await testBackground({ lists: LISTS });
    // The private lists' keys are here: the backup before the clean-up is complete.
    for (const id of [VAULT, DIARY]) {
      await keyStore(t.namespace).saveListKey(id, (await generateKey()).key);
    }
    await savedWindow(t, 'w', MAIN_LIST);
    await savedWindow(t, 'v', MAIN_LIST);
    // Meanwhile (another view, the sync) a note comes into one of them.
    t.commit.enqueue(
      () => void t.state.sync.tree.insert({ id: 'note', type: 'note', text: 'mine' }, 'w'),
    );
    await t.settle();
    const cleanup = (id: string) => ({
      type: 'delete' as const,
      nodeId: id,
      withChildren: true,
      onlyIfJust: [`${id}-tab`],
    });
    await t.fromView({
      type: 'batch',
      label: 'Clean up',
      messages: [cleanup('w'), cleanup('v')],
      backupFirst: true,
    });
    expect(t.state.sync.tree.get('v')).toBeUndefined();
    expect(t.state.sync.tree.get('w-tab')).toBeUndefined();
    expect(t.state.sync.tree.get('note')?.parentId).toBe('w');
    // One step: undo brings all of it back.
    await t.fromView({ type: 'undo' });
    for (const id of ['v', 'v-tab', 'w-tab']) expect(t.state.sync.tree.get(id)).toBeDefined();
  });
});

describe('a window of a private list that comes back as a new window', () => {
  it('is its saved window again: nothing left in a normal list, said, but no step', async () => {
    const t = await testBackground({ lists: LISTS });
    t.commit.enqueue(() => {
      const tree = t.state.sync.tree;
      tree.insert(
        { id: 'v', type: 'window', chromeWindowId: null, createdAt: 0, listId: VAULT },
        ROOT_ID,
      );
      for (const n of [70, 71]) {
        tree.insert(
          {
            id: `v${n}`,
            type: 'tab',
            chromeTabId: null,
            url: `https://example.com/${n}`,
            title: `${n}`,
            pinned: false,
            active: false,
            openAtClose: true,
          },
          'v',
        );
      }
    });
    await t.settle();
    // Its tabs come one by one, after a new tab: in a normal list until it is recognized.
    t.browserModel.open(7, false);
    t.events.windowCreated({ id: 7, incognito: false });
    t.events.tabCreated(t.browserModel.addTab(7, 79, 'about:newtab'));
    for (const id of [70, 71]) {
      t.events.tabCreated(t.browserModel.addTab(7, id, `https://example.com/${id}`));
    }
    await t.settle();
    expect(t.state.sync.tree.childrenOf(ROOT_ID).map((n) => n.id)).toEqual(['v']);
    expect((t.state.sync.tree.get('v') as WindowNode).chromeWindowId).toBe(7);
    expect(listNow(t, t.state.sync.nodeOfTab(79)!.id)).toBe(VAULT);
    expect(refused(t)).toEqual([]);
    expect(t.commit.undoState().undo).toEqual([]);
    expect(JSON.stringify(t.views)).toContain(texts.background.windowAdopted('').slice(0, 8));
    const stored = await t.store.loadNodes();
    expect(stored.filter((n) => n.type === 'window').map((n) => n.id)).toEqual(['v']);
  });
});

describe('every other change that would cross is put back', () => {
  it("a change of an entry's list from elsewhere (as the sync makes it)", async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'v', VAULT);
    t.commit.enqueue(() => void t.state.sync.tree.update('v', { listId: MAIN_LIST }));
    await t.settle();
    expect(listNow(t, 'v')).toBe(VAULT);
    const entry = refused(t)[0];
    expect(entry).toEqual({ kind: 'crossing-refused', data: { kind: 'change' } });
    expect(JSON.stringify(t.logged)).not.toContain('"v"');
  });
});
