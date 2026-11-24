import { describe, expect, it } from 'vitest';
import { DiagnosticLog, describeNode, urlHash } from '../diagnostics';
import { TreeSync, type BrowserGroup, type BrowserTab, type BrowserWindow } from './sync';
import { Tree } from './tree';
import { ROOT_ID, type GroupNode, type TabNode, type TreeNode, type WindowNode } from './types';

let counter = 0;
const newSync = (tree = Tree.empty()) =>
  new TreeSync(tree, { newId: () => `n${++counter}`, now: () => 0 });

function tab(id: number, windowId: number, groupId = -1): BrowserTab {
  return {
    id,
    windowId,
    url: `https://example.com/${id}`,
    title: `Tab ${id}`,
    pinned: false,
    active: false,
    groupId,
  };
}

const group = (
  id: number,
  title = `G${id}`,
  color: BrowserGroup['color'] = 'blue',
): BrowserGroup => ({
  id,
  title,
  color,
  collapsed: false,
});

/** A window from [tabId, groupId] pairs (a plain number for an ungrouped tab). */
function win(
  id: number,
  tabs: (number | [number, number])[],
  groups: BrowserGroup[] = [],
): BrowserWindow {
  return {
    id,
    tabs: tabs.map((t) => (Array.isArray(t) ? tab(t[0], id, t[1]) : tab(t, id))),
    groups,
  };
}

/** The window's children: tab ids, groups as `G<title>(...)`, saved entries with `°`. */
function shape(sync: TreeSync, id: string): string[] {
  return sync.tree.childrenOf(id).map((node: TreeNode) => {
    if (node.type === 'group') {
      const mark = node.chromeGroupId === null ? '°' : '';
      return `${node.title ?? ''}${mark}(${shape(sync, node.id).join(',')})`;
    }
    if (node.type === 'tab') return node.chromeTabId === null ? '°' : String(node.chromeTabId);
    return node.type;
  });
}

const windowNode = (sync: TreeSync, i = 0) => sync.tree.childrenOf(ROOT_ID)[i] as WindowNode;

describe('tab groups', () => {
  it('follow the browser: groups, their tabs and their order', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [[10, 7], [11, 7], 12], [group(7, 'Shop', 'red')]));
    const w = windowNode(sync).id;

    expect(shape(sync, w)).toEqual(['Shop(10,11)', '12']);
    const g = sync.tree.childrenOf(w)[0] as GroupNode;
    expect(g).toMatchObject({ chromeGroupId: 7, color: 'red' });

    // Reordered in the browser: the group counts where its first tab is.
    sync.syncWindow(win(1, [12, [11, 7], [10, 7]], [group(7, 'Shop', 'red')]));
    expect(shape(sync, w)).toEqual(['12', 'Shop(11,10)']);

    // Renamed, recoloured, collapsed in the browser.
    sync.syncWindow(
      win(1, [12, [11, 7], [10, 7]], [{ ...group(7, 'Laden', 'green'), collapsed: true }]),
    );
    expect(sync.tree.require(g.id)).toMatchObject({
      title: 'Laden',
      color: 'green',
      collapsed: true,
    });
  });

  it('moves tabs into and out of groups and drops groups the browser removed', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [[10, 7], [11, 7], 12], [group(7)]));
    const w = windowNode(sync).id;

    sync.syncWindow(win(1, [[10, 7], 11, [12, 7]], [group(7)]));
    expect(shape(sync, w)).toEqual(['G7(10,12)', '11']);

    sync.syncWindow(win(1, [10, 11, 12], []));
    expect(shape(sync, w)).toEqual(['10', '11', '12']);
  });

  it('keeps a group with saved tabs as a saved group when the browser removes it', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [[10, 7], [11, 7], 12], [group(7)]));
    const w = windowNode(sync).id;

    sync.saveTab(sync.nodeOfTab(11)!.id);
    sync.syncWindow(win(1, [10, 12], []));

    expect(shape(sync, w)).toEqual(['G7°(°)', '10', '12']);
  });

  it('nests new tabs under their opener only within the same group', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [[10, 7], 11], [group(7)]));
    const w = windowNode(sync).id;

    sync.syncWindow({
      ...win(1, [[10, 7], [12, 7], 11, 13], [group(7)]),
      tabs: [
        tab(10, 1, 7),
        { ...tab(12, 1, 7), openerTabId: 10 },
        tab(11, 1),
        { ...tab(13, 1), openerTabId: 10 },
      ],
    });

    const groupId = sync.tree.childrenOf(w)[0]!.id;
    expect(sync.tree.childrenOf(sync.nodeOfTab(10)!.id).map((n) => n.id)).toEqual([
      sync.nodeOfTab(12)!.id,
    ]);
    expect(sync.tree.require(sync.nodeOfTab(13)!.id).parentId).toBe(w);
    expect(sync.groupOf(sync.nodeOfTab(12)!.id)).toBe(groupId);
  });

  it('keeps groups of a closed named window as saved groups', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [[10, 7], 11], [group(7)]));
    const w = windowNode(sync).id;
    sync.rename(w, 'Projekt');

    sync.windowRemoved(1);
    sync.finishPendingClosings();

    expect(shape(sync, w)).toEqual(['G7°(°)', '°']);
  });

  it('finds saved groups again after a restart by their tabs', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [[10, 7], [11, 7], 12], [group(7, 'Shop')]));
    const w = windowNode(sync).id;
    const groupNodeId = sync.tree.childrenOf(w)[0]!.id;

    // New session: new ids for everything, same pages.
    const restored = win(5, [[50, 3], [51, 3], 52], [group(3, 'Shop')]);
    restored.tabs.forEach((t, i) => (t.url = `https://example.com/${10 + i}`));
    sync.reconcile([restored], { newSession: true });

    expect(sync.tree.childrenOf(w)[0]).toMatchObject({ id: groupNodeId, chromeGroupId: 3 });
    expect(shape(sync, w)).toEqual(['Shop(50,51)', '52']);
  });

  it('unlinks groups that no longer exist after the service worker restarts', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [[10, 7], 11], [group(7)]));
    const w = windowNode(sync).id;

    sync.reconcile([win(1, [10, 11], [])]);

    expect(shape(sync, w)).toEqual(['10', '11']);
  });

  it('plans what the browser has to do so that it matches the tree', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10, 11, [12, 7]], [group(7)]));
    const w = windowNode(sync).id;
    const [t10, t11, t12] = [10, 11, 12].map((id) => sync.nodeOfTab(id)!.id);
    const actual = new Map([
      [10, -1],
      [11, -1],
      [12, 7],
    ]);

    const newGroup = sync.groupTabs([t10!, t11!])!;
    sync.rename(newGroup, 'Neu');
    expect(sync.groupPlan(w, actual)).toEqual({
      ungroup: [],
      join: [],
      create: [
        { groupNodeId: newGroup, tabIds: [10, 11], title: 'Neu', color: 'grey', collapsed: false },
      ],
    });

    sync.linkGroup(newGroup, 8);
    actual.set(10, 8);
    actual.set(11, 8);
    const existing = sync.tree
      .childrenOf(w)
      .find((n) => n.type === 'group' && n.chromeGroupId === 7)!;
    sync.move(t11!, t12!, 'after');
    expect(sync.tree.require(t11!).parentId).toBe(existing.id);
    sync.move(t12!, w, 'inside');
    expect(sync.groupPlan(w, actual)).toEqual({
      ungroup: [12],
      join: [{ groupId: 7, tabIds: [11] }],
      create: [],
    });
  });

  it('closes a group: tabs and group become saved', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [[10, 7], [11, 7], 12], [group(7)]));
    const w = windowNode(sync).id;
    const g = sync.tree.childrenOf(w)[0]!.id;

    expect(sync.saveGroup(g)).toEqual([10, 11]);
    expect(shape(sync, w)).toEqual(['G7°(°,°)', '12']);
    // The browser drops the empty group; the saved group stays.
    sync.syncWindow(win(1, [12], []));
    expect(shape(sync, w)).toEqual(['G7°(°,°)', '12']);
  });

  it('opens a saved group of a saved window in that window alone', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [[10, 7], 11], [group(7)]));
    const w = windowNode(sync).id;
    const g = sync.tree.childrenOf(w)[0]!.id;
    sync.saveWindow(w);

    const plan = sync.restorePlan(g);
    expect(plan?.kind === 'window' && plan.tabs.map((t) => t.url)).toEqual([
      'https://example.com/10',
    ]);
  });

  it('keeps groups inside windows', () => {
    const sync = newSync();
    sync.reconcile([win(1, [[10, 7]], [group(7)]), win(2, [20])]);
    const g = sync.tree.childrenOf(windowNode(sync).id)[0]!.id;
    const nodes = sync.tree.map;

    expect(sync.move(g, sync.nodeOfTab(20)!.id, 'inside')).toBeUndefined();
    expect(sync.move(g, windowNode(sync).id, 'before')).toBeUndefined();
    expect(sync.move(g, sync.nodeOfTab(20)!.id, 'after')).toMatchObject({ tabIds: [10] });
    expect(nodes.get(g)).toBeDefined();
  });
});

describe('restart matching', () => {
  it('tells windows with the same tabs apart by their position', () => {
    const sync = newSync();
    sync.reconcile([
      {
        ...win(1, [10, 11]),
        bounds: { left: 0, top: 0, width: 800, height: 600 },
        state: 'normal',
      },
      {
        ...win(2, [20, 21]),
        bounds: { left: 900, top: 0, width: 800, height: 600 },
        state: 'normal',
      },
    ]);
    // Same pages in both windows.
    for (const id of [20, 21]) {
      const node = sync.nodeOfTab(id)!;
      sync.tree.update<TabNode>(node.id, { url: `https://example.com/${id - 10}` });
    }
    const [left, right] = sync.tree.childrenOf(ROOT_ID).map((n) => n.id);
    sync.rename(left!, 'links');
    sync.rename(right!, 'rechts');

    // The browser restores them in the other order.
    const restored = (id: number, left: number): BrowserWindow => ({
      id,
      tabs: [10, 11]
        .map((t) => tab(id * 100 + t, id))
        .map((t, i) => ({ ...t, url: `https://example.com/${10 + i}` })),
      bounds: { left, top: 0, width: 800, height: 600 },
      state: 'normal',
    });
    sync.reconcile([restored(8, 900), restored(9, 0)], { newSession: true });

    expect(sync.tree.require(left!)).toMatchObject({ chromeWindowId: 9 });
    expect(sync.tree.require(right!)).toMatchObject({ chromeWindowId: 8 });
  });
});

describe('diagnostic log', () => {
  it('keeps the latest entries only', () => {
    let now = 0;
    const log = new DiagnosticLog(3, () => ++now);
    log.load([{ t: -1, kind: 'old' }]);
    for (const kind of ['a', 'b', 'c']) log.add(kind, { n: 1 });

    expect(log.all().map((e) => e.kind)).toEqual(['a', 'b', 'c']);
    expect(log.all()[0]).toEqual({ t: 1, kind: 'a', data: { n: 1 } });
  });

  it('describes nodes without titles or addresses', () => {
    const sync = newSync();
    sync.syncWindow(win(1, [10]));
    const tabNode = sync.nodeOfTab(10)!;

    const described = describeNode(tabNode);
    expect(JSON.stringify(described)).not.toContain('example.com');
    expect(JSON.stringify(described)).not.toContain('Tab 10');
    expect(described.url).toBe(urlHash('https://example.com/10'));
    expect(urlHash('a')).not.toBe(urlHash('b'));
    expect(urlHash('https://example.com/10')).toMatch(/^[0-9a-f]{8}$/);
  });
});
