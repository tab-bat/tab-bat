import { describe, expect, it } from 'vitest';
import { parseBackup } from './backup';
import {
  BIG_TREE_SIZES,
  bigTreeBackup,
  CLICK_PAUSE_MS,
  countsPerList,
  DEV_MENU_CLICKS,
  devMenuShown,
  isDevMenuMessage,
  placeRows,
  versionClick,
  type ClickRun,
} from './dev-menu';
import { MAX_BACKUP_NODES } from './limits';
import { listId, TestTree } from './tree/test-tree';
import { MAIN_LIST, PRIVATE_LIST } from './tree/types';

describe('opening the developer menu', () => {
  /** Clicks at these times; what the last one said. */
  function clicks(times: number[], open = false) {
    let run: ClickRun | undefined;
    const notes = times.map((at) => {
      const next = versionClick(run, at, open);
      run = next.run;
      return next.note;
    });
    return { notes, run };
  }

  it('seven clicks in a row open it; the last four are counted down', () => {
    const { notes, run } = clicks([0, 100, 200, 300, 400, 500, 600]);
    expect(notes).toEqual([
      { kind: 'none' },
      { kind: 'none' },
      { kind: 'left', left: 4 },
      { kind: 'left', left: 3 },
      { kind: 'left', left: 2 },
      { kind: 'left', left: 1 },
      { kind: 'opened' },
    ]);
    expect(notes).toHaveLength(DEV_MENU_CLICKS);
    // Counted anew afterwards.
    expect(run).toBeUndefined();
  });

  it('a pause, or a clock that went back, starts counting anew', () => {
    const paused = clicks([0, 100, 200, 300, 300 + CLICK_PAUSE_MS + 1]);
    expect(paused.notes.at(-1)).toEqual({ kind: 'none' });
    expect(paused.run).toEqual({ count: 1, at: 300 + CLICK_PAUSE_MS + 1 });
    expect(clicks([1000, 500]).run).toEqual({ count: 1, at: 500 });
    // Just within the pause still counts.
    expect(clicks([0, CLICK_PAUSE_MS]).run).toEqual({ count: 2, at: CLICK_PAUSE_MS });
  });

  it('once open, a click only says so', () => {
    expect(clicks([0], true).notes).toEqual([{ kind: 'already' }]);
  });

  it('shows in a test build, else only once opened (true as stored, nothing else)', () => {
    expect(devMenuShown(undefined, true)).toBe(true);
    expect(devMenuShown(false, true)).toBe(true);
    expect(devMenuShown(true, false)).toBe(true);
    for (const stored of [undefined, null, false, 'true', 1, {}]) {
      expect(devMenuShown(stored, false), String(stored)).toBe(false);
    }
  });
});

describe('the requests of the developer menu', () => {
  it('takes its requests with their fixed choices', () => {
    for (const message of [
      { type: 'dev-inside' },
      { type: 'dev-diagnostics' },
      { type: 'dev-big-tree-remove' },
      { type: 'dev-backup', kind: 'automatic' },
      { type: 'dev-backup', kind: 'update' },
      { type: 'dev-fail-round', place: 'local' },
      { type: 'dev-fail-round', place: 'webdav' },
      { type: 'dev-fail-round', place: 'server' },
      { type: 'dev-big-tree', size: 'small' },
      { type: 'dev-big-tree', size: 'large' },
      { type: 'dev-big-tree', size: 'huge' },
    ]) {
      expect(isDevMenuMessage(message), JSON.stringify(message)).toBe(true);
    }
  });

  it('refuses anything else', () => {
    for (const message of [
      undefined,
      null,
      'dev-inside',
      [],
      { type: 'sync-now' },
      { type: 'dev-backup' },
      { type: 'dev-backup', kind: 'pinned' },
      { type: 'dev-fail-round', place: 'lists' },
      { type: 'dev-fail-round', place: 'toString' },
      { type: 'dev-big-tree', size: 'giant' },
      { type: 'dev-big-tree', size: 'constructor' },
      { type: 'dev-big-tree', size: 450 },
      { type: 'toString' },
    ]) {
      expect(isDevMenuMessage(message), JSON.stringify(message)).toBe(false);
    }
  });
});

describe('looking inside', () => {
  const WORK = listId('work');

  it('counts windows, tabs and entries per list, in the order of the lists', () => {
    const tree = new TestTree();
    tree.window('w1');
    tree.tab('t1', 'w1');
    tree.tab('t2', 't1');
    tree.note('n1', 'w1');
    tree.window('w2', { listId: WORK });
    tree.tab('t3', 'w2');
    tree.separator('s1', 'root', { listId: WORK });
    const counts = countsPerList(tree.nodes.values(), [
      { id: WORK, name: 'Work' },
      { id: MAIN_LIST, name: '' },
      { id: listId('empty'), name: 'Empty' },
    ]);
    expect(counts).toEqual([
      { listId: WORK, windows: 1, tabs: 1, entries: 3 },
      { listId: MAIN_LIST, windows: 1, tabs: 2, entries: 4 },
      { listId: listId('empty'), windows: 0, tabs: 0, entries: 0 },
    ]);
  });

  it('leaves the private windows out altogether', () => {
    const tree = new TestTree();
    tree.window('p1', { listId: PRIVATE_LIST, chromeWindowId: 9 });
    tree.tab('pt', 'p1', { chromeTabId: 90 });
    tree.window('w1');
    const counts = countsPerList(tree.nodes.values(), [
      { id: MAIN_LIST, name: '' },
      { id: PRIVATE_LIST, name: '' },
    ]);
    expect(counts).toEqual([{ listId: MAIN_LIST, windows: 1, tabs: 0, entries: 1 }]);
  });

  it('counts an entry seen twice once, and passes over ids without an entry', () => {
    const tree = new TestTree();
    tree.window('w1');
    tree.tab('t1', 'w1');
    tree.nodes.get('w1')!.children.push('t1', 'missing');
    tree.nodes.get('root')!.children.push('gone');
    expect(countsPerList(tree.nodes.values(), [])).toEqual([
      { listId: MAIN_LIST, windows: 1, tabs: 1, entries: 2 },
    ]);
    expect(countsPerList([], [{ id: MAIN_LIST, name: '' }])).toEqual([
      { listId: MAIN_LIST, windows: 0, tabs: 0, entries: 0 },
    ]);
  });

  it('shows each storage location as stored: times and the last problem, nothing else', () => {
    const rows = placeRows(
      {
        error: 'Failed to fetch',
        errors: { webdav: 'Failed to fetch', lists: 'x' },
        places: {
          webdav: { lastSync: 1, lastBackup: 2, failedAt: 3 },
          server: { lastSync: 4, liveRefused: true },
        },
      },
      ['local', 'webdav', 'server'],
    );
    expect(rows).toEqual([
      { place: 'local' },
      { place: 'webdav', lastSync: 1, lastBackup: 2, failedAt: 3, error: 'Failed to fetch' },
      { place: 'server', lastSync: 4, liveRefused: true },
    ]);
    expect(placeRows({}, [])).toEqual([]);
  });
});

describe('a test list for big trees', () => {
  it('has the windows and tabs of its size, all saved, in the list, and reads as a backup', () => {
    const list = listId('test');
    const data = bigTreeBackup(list, 'small', 5);
    const { windows, tabs } = BIG_TREE_SIZES.small;
    const read = parseBackup(JSON.stringify(data));
    const windowNodes = read.nodes.filter((node) => node.type === 'window');
    const tabNodes = read.nodes.filter((node) => node.type === 'tab');
    expect(windowNodes).toHaveLength(windows);
    expect(tabNodes).toHaveLength(windows * tabs);
    expect(windowNodes.every((node) => node.listId === list && node.chromeWindowId === null)).toBe(
      true,
    );
    expect(
      tabNodes.every(
        (node) =>
          node.chromeTabId === null && node.url.startsWith('https://example.com/tab-bat-test/'),
      ),
    ).toBe(true);
    expect(read.createdAt).toBe(5);
    expect(BIG_TREE_SIZES.large.windows * BIG_TREE_SIZES.large.tabs).toBeGreaterThanOrEqual(6000);
  });

  it('the biggest: 1,000 windows and 20,000 tabs, within what an import takes', () => {
    const data = bigTreeBackup(listId('test'), 'huge', 5);
    expect(BIG_TREE_SIZES.huge).toEqual({ windows: 1000, tabs: 20 });
    expect(data.nodes.filter((node) => node.type === 'tab')).toHaveLength(20_000);
    // The root, the windows and the tabs: an import refuses more than `MAX_BACKUP_NODES`.
    expect(data.nodes).toHaveLength(21_001);
    expect(data.nodes.length).toBeLessThanOrEqual(MAX_BACKUP_NODES);
    expect(() => parseBackup(JSON.stringify(data))).not.toThrow();
  });
});
