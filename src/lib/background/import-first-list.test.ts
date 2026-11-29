/**
 * Moving to the store version: an import "each into its list" whose file has no first list
 * (it was deleted in the old build) leaves no empty first list of the new install behind.
 * Only that list, as the install made it, gives its place; a list someone used never does.
 * Through the real queue, lists, actions and handlers (see `test-background.ts`).
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createBackup, type BackupData } from '../backup';
import { syncSetting } from '../settings';
import type { ListInfo } from '../tree/lists';
import { listOf } from '../tree/lists';
import { listId } from '../tree/test-tree';
import { MAIN_LIST, ROOT_ID, type ListId, type NodeId } from '../tree/types';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const WORK = listId('work');
/** The first list as a fresh install makes it, named at the first start. */
const FRESH: ListInfo = { id: MAIN_LIST, name: 'My list', archiveSize: 20 };

beforeEach(() => fakeBrowser.reset());
afterEach(() => fakeBrowser.reset());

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

/** An export of the old build: one saved window in "Work", no first list. */
function exportWithoutFirstList(): BackupData {
  return {
    ...createBackup(
      [
        { id: ROOT_ID, type: 'root', parentId: null, children: ['w'] },
        {
          id: 'w',
          type: 'window',
          parentId: ROOT_ID,
          children: ['w-tab'],
          chromeWindowId: null,
          createdAt: 0,
          name: 'Work window',
          listId: WORK,
        },
        {
          id: 'w-tab',
          type: 'tab',
          parentId: 'w',
          children: [],
          chromeTabId: null,
          url: 'https://example.com/work',
          title: 'Work',
          pinned: false,
          active: false,
        },
      ],
      1,
    ),
    lists: [{ id: WORK, name: 'Work' }],
  };
}

const listIds = (t: Background) => t.lists.lists.map((l) => l.id);
const listNow = (t: Background, id: NodeId) => listOf(t.state.sync.tree.map, id);
const importAll = (t: Background) =>
  t.fromView({ type: 'import', data: exportWithoutFirstList(), target: 'keep' });

describe('the fresh first list after an import of other lists', () => {
  it('gives its place: the open window and new windows go to the imported list', async () => {
    const t = await testBackground({ lists: [FRESH] });
    const open = await openWindow(t, 1, [11, 12]);
    expect(listNow(t, open)).toBe(MAIN_LIST);
    await importAll(t);
    expect(listIds(t)).toEqual([WORK]);
    expect(listNow(t, open)).toBe(WORK);
    expect(t.lists.defaultList).toBe(WORK);
    expect(t.lists.activeDefault()).toBe(WORK);
    expect(t.lists.listForNewWindow()).toBe(WORK);
    expect(t.logged.some((e) => e.kind === 'first-list-given-up')).toBe(true);
    // A window opened afterwards goes there too.
    const later = await openWindow(t, 2, [21]);
    expect(listNow(t, later)).toBe(WORK);
  });

  it('undoing the import leaves the open window shown, in a list that is there', async () => {
    const t = await testBackground({ lists: [FRESH] });
    const open = await openWindow(t, 1, [11]);
    await importAll(t);
    await t.fromView({ type: 'undo' });
    expect(t.state.sync.tree.get(open)?.type).toBe('window');
    expect(listIds(t)).toContain(listNow(t, open));
  });

  /** The import of other lists, and that the first list stayed with the open window in it. */
  async function staysWith(lists: ListInfo[], before?: (t: Background) => Promise<void>) {
    const t = await testBackground({ lists });
    const open = await openWindow(t, 1, [11]);
    await before?.(t);
    await importAll(t);
    expect(listIds(t)).toEqual([MAIN_LIST, WORK]);
    expect(listNow(t, open)).toBe(MAIN_LIST);
    expect(t.lists.defaultList).toBe(MAIN_LIST);
    return t;
  }

  it('a renamed first list stays', async () => {
    await staysWith([{ ...FRESH, name: 'Home' }]);
  });

  it('a first list with a saved window stays', async () => {
    await staysWith([FRESH], async (t) => {
      t.commit.enqueue(() => {
        t.state.sync.tree.insert(
          { id: 'mine', type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST },
          ROOT_ID,
        );
      });
      await t.settle();
    });
  });

  it('a first list whose open window has a name stays', async () => {
    await staysWith([FRESH], async (t) => {
      const [open] = t.state.sync.tree.childrenOf(ROOT_ID);
      await t.fromView({ type: 'rename', nodeId: open!.id, name: 'Mine' });
      expect(t.state.sync.tree.get(open!.id)).toMatchObject({ name: 'Mine' });
    });
  });

  it('with a storage location set up here, it stays', async () => {
    await syncSetting.setValue({ ...(await syncSetting.getValue()), connected: ['local'] });
    const t = await staysWith([FRESH]);
    expect(t.logged).toContainEqual({ kind: 'first-list-kept', data: { reason: 'storage' } });
  });

  it('an import into one chosen list makes no list: the first list stays', async () => {
    const t = await testBackground({ lists: [FRESH] });
    await openWindow(t, 1, [11]);
    await t.fromView({ type: 'import', data: exportWithoutFirstList(), target: MAIN_LIST });
    expect(listIds(t)).toEqual([MAIN_LIST]);
  });

  it('a file with the first list: it goes back into it, nothing given up', async () => {
    const t = await testBackground({ lists: [FRESH] });
    const data = exportWithoutFirstList();
    data.nodes = data.nodes.map((n) => (n.id === 'w' ? { ...n, listId: MAIN_LIST as ListId } : n));
    await t.fromView({ type: 'import', data, target: 'keep' });
    expect(listIds(t)).toEqual([MAIN_LIST]);
  });
});
