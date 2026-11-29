import { describe, expect, it } from 'vitest';
import { t } from '@/lib/i18n';
import { tabsOf } from '@/lib/tree/labels';
import { listOf } from '@/lib/tree/lists';
import { sectionMembers } from '@/lib/tree/sections';
import { TestTree } from '@/lib/tree/test-tree';
import { countsAsOpen, worksThrough } from '@/lib/tree/tree-actions';
import { PRIVATE_LIST, type NodeId, type TreeNode } from '@/lib/tree/types';
import { menuFor, type Choosing, type MenuClient, type MenuOptions } from './context-menu-items';
import { listId } from '../../lib/tree/test-tree';

/** A tree view with the queries the menu asks; its actions do nothing. */
function stubClient(nodes: Map<NodeId, TreeNode>, selected: NodeId[] = []): MenuClient {
  const queries: Partial<MenuClient> = {
    nodes,
    windowLabel: 'domains',
    collapsedLists: [],
    isOpen: countsAsOpen,
    selectedFor: (id) => (selected.includes(id) && selected.length > 1 ? selected : [id]),
    targetsFor: (id) => (selected.includes(id) && selected.length > 1 ? selected : [id]),
    splitPartners: () => [],
    sectionWindows: (id) =>
      sectionMembers(nodes, id).filter((m) => nodes.get(m)?.type === 'window'),
    lastOpenTabs: () => [],
    canFlatten: () => false,
    worksThrough: (id) => worksThrough(nodes, id),
    groupOf: () => undefined,
    tabsIn: (ids) => ids.flatMap((id) => tabsOf(nodes, id)),
  };
  return new Proxy(queries, {
    get: (target, key: string) => (key in target ? target[key as never] : () => undefined),
  }) as MenuClient;
}

const options = (choosing?: Choosing): MenuOptions => ({
  choosing,
  choose: () => undefined,
  privateAllowed: true,
  canSplit: false,
});

const labels = (client: MenuClient, nodeId: NodeId, choosing?: Choosing) =>
  menuFor(client, { nodeId }, options(choosing))
    .flat()
    .map((item) => item.label);

const text = t.contextMenu;

describe('menuFor', () => {
  it('a locked window offers no "open all tabs", only bringing it to the front', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, locked: true });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w');
    const items = labels(stubClient(tree.nodes), 'w');
    expect(items).not.toContain(text.openAllTabs);
    expect(items).toContain(text.bringToFront);
    expect(items).toContain(text.unlock);
  });

  it('a partly open window offers opening all its tabs', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w');
    const items = labels(stubClient(tree.nodes), 'w');
    expect(items).toContain(text.openAllTabs);
    expect(items).toContain(text.bringToFrontOnly);
    expect(items).toContain(text.lock);
  });

  it('a private entry can only be closed, not closed and kept', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, listId: PRIVATE_LIST });
    tree.tab('a', 'w', { chromeTabId: 1 });
    const client = stubClient(tree.nodes);
    expect(listOf(tree.nodes, 'a')).toBe(PRIVATE_LIST);
    const close = menuFor(client, { nodeId: 'a' }, options()).at(-1)!;
    expect(close.map((item) => item.label)).toEqual([text.close]);
  });

  it('an open entry in a saved list closes and stays, or closes and goes', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 1 });
    const close = menuFor(stubClient(tree.nodes), { nodeId: 'a' }, options()).at(-1)!;
    expect(close.map((item) => item.label)).toEqual([text.closeKeepSaved, text.closeAndDelete]);
    expect(close[1]!.danger).toBe(true);
  });

  it('a saved tab opens and is deleted', () => {
    const tree = new TestTree();
    tree.window('w');
    tree.tab('a', 'w');
    const groups = menuFor(stubClient(tree.nodes), { nodeId: 'a' }, options());
    expect(groups[0]!.map((item) => item.label)).toEqual([text.open, text.openPrivate]);
    expect(groups.at(-1)!.map((item) => item.label)).toEqual([text.delete]);
  });

  it('a tab is pinned or let go, open or saved; sound only while it plays', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w');
    tree.tab('b', 'w', { pinned: true, chromeTabId: 2, muted: true });
    expect(labels(stubClient(tree.nodes), 'a')).toContain(text.pin);
    expect(labels(stubClient(tree.nodes), 'a')).not.toContain(text.mute);
    expect(labels(stubClient(tree.nodes), 'b')).toEqual(
      expect.arrayContaining([text.unpin, text.unmute]),
    );
  });

  it('a section offers opening and closing all its windows', () => {
    const tree = new TestTree();
    tree.separator('s');
    tree.window('w1', { chromeWindowId: 1 });
    tree.window('w2');
    const items = labels(stubClient(tree.nodes), 's');
    expect(items).toContain(text.openAllWindows);
    expect(items).toContain(text.closeAllWindows);
    expect(items).toContain(text.dissolveSection);
  });

  it('greys out opening privately without the right to it', () => {
    const tree = new TestTree();
    tree.window('w');
    const item = menuFor(
      stubClient(tree.nodes),
      { nodeId: 'w' },
      {
        ...options(),
        privateAllowed: false,
      },
    )
      .flat()
      .find((i) => i.label === text.openPrivate);
    expect(item?.disabled).toBe(true);
    expect(item?.hint).toBe(text.openPrivateNotAllowed);
  });

  it('acts on the selection: closing kept only if not all are private', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w');
    const items = labels(stubClient(tree.nodes, ['a', 'b']), 'a');
    expect(items).toContain(text.closeManyKeepSaved);
    expect(items).toContain(text.delete);
    expect(items).toContain(text.open);
    // Open entries of the private windows only: never kept, so only closing.
    tree.window('p', { chromeWindowId: 2, listId: PRIVATE_LIST });
    tree.tab('x', 'p', { chromeTabId: 3 });
    tree.tab('y', 'p', { chromeTabId: 4 });
    const secret = labels(stubClient(tree.nodes, ['x', 'y']), 'x');
    expect(secret).not.toContain(text.closeManyKeepSaved);
    expect(secret).toContain(text.close);
    expect(labels(stubClient(tree.nodes, ['a', 'x']), 'a')).toContain(text.closeManyKeepSaved);
  });

  // It sent its move directly, past the question before leaving a private list.
  it('"Merge with" merges through the view, which asks first where needed', () => {
    const tree = new TestTree();
    tree.window('w');
    tree.window('other');
    const merged: NodeId[][] = [];
    const client = new Proxy(stubClient(tree.nodes), {
      get: (target, key: string) =>
        key === 'mergeWindows'
          ? (ids: NodeId[]) => merged.push(ids)
          : (target as Record<string, unknown>)[key],
    }) as MenuClient;
    const [item] = menuFor(client, { nodeId: 'w' }, options('merge')).flat();
    item!.run!();
    expect(merged).toEqual([['other', 'w']]);
  });

  it('shows the choices instead of the entries, with a way back', () => {
    const tree = new TestTree();
    tree.window('w');
    tree.window('other');
    const merge = labels(stubClient(tree.nodes), 'w', 'merge');
    expect(merge.at(-1)).toBe(text.back);
    expect(merge).toHaveLength(2);
    expect(labels(stubClient(tree.nodes), 'w', 'move')).toEqual([
      text.moveByClick,
      text.moveToStart,
      text.moveToEnd,
      text.back,
    ]);
  });

  it("a list's head: new window, folding and the list's settings", () => {
    const tree = new TestTree();
    const groups = menuFor(
      stubClient(tree.nodes),
      { nodeId: 'x', listId: listId('L1') },
      options(),
    );
    expect(groups.flat().map((item) => item.label)).toEqual([
      text.newWindowInList,
      text.collapse,
      text.listSettings,
    ]);
    const privateHead = menuFor(
      stubClient(tree.nodes),
      { nodeId: 'x', listId: PRIVATE_LIST },
      options(),
    );
    expect(privateHead.at(-1)!.map((item) => item.label)).toEqual([t.privateWindows.closeAll]);
  });
});
