/**
 * The logic the tracker wires: the log's view of private ids and window links, the trees
 * shown read only, the quick list's shortcut and what the diagnostic file leaves out.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ToViewMessage } from '../messages';
import { listId, TestTree } from '../tree/test-tree';
import { Tree } from '../tree/tree';
import { PRIVATE_LIST, type TreeNode } from '../tree/types';
import { diagnosticsFile, inPrivateList } from './diagnostics-file';
import { privateIds, privateScrubbedLog, windowLinks } from './log-context';
import { toggleQuickList, type QuickListParts } from './quick-list';
import { allRemotes } from './remotes';
import type { RemoteTree } from './sync-engine';

/** Open window w (1) with tab a (10), saved window s, private window p (2) with tab pt (20). */
function sample() {
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('a', 'w', { chromeTabId: 10 });
  tree.window('s');
  tree.window('p', { chromeWindowId: 2, listId: PRIVATE_LIST });
  tree.tab('pt', 'p', { chromeTabId: 20 });
  tree.window('secret', { listId: listId('secret') });
  tree.tab('st', 'secret');
  return Tree.fromNodes(tree.nodes.values());
}

describe('the log', () => {
  it('links of open windows, without private ones', () => {
    expect(windowLinks(sample())).toEqual([{ node: 'w', window: 1 }]);
  });

  it('links as the log writes them: a window it takes out elsewhere, it takes out there too', () => {
    const tree = sample();
    const logged: unknown[] = [];
    const log = privateScrubbedLog(
      {
        tree: () => tree,
        held: () => false,
        // Window 1 a private browser window, though its node is in a normal list.
        privateWindows: () => ({ isPrivate: (id) => id === 1 }),
      },
      (_, data) => logged.push(data),
    );
    log('start', { window: 1, links: windowLinks(tree) });
    expect(logged).toEqual([{ window: '(private)', links: [{ node: 'w', window: '(private)' }] }]);
  });

  it('private ids: nodes held back, their browser ids, and private windows', () => {
    const tree = sample();
    const held = (_: unknown, id: string) => id === 'p' || id === 'pt';
    let ready = false;
    const isPrivate = privateIds({
      tree: () => (ready ? tree : undefined),
      held,
      privateWindows: () => (ready ? { isPrivate: (id) => id === 3 } : undefined),
    });
    // Before the start nothing is private.
    expect(isPrivate('pt')).toBe(false);
    expect(isPrivate(3)).toBe(false);
    ready = true;
    expect(isPrivate('pt')).toBe(true);
    expect(isPrivate(20)).toBe(true);
    expect(isPrivate(2)).toBe(true);
    expect(isPrivate(3)).toBe(true);
    expect(isPrivate('a')).toBe(false);
    expect(isPrivate(10)).toBe(false);
  });
});

describe('the trees shown read only', () => {
  const remote = (id: string, name: string) =>
    ({ machine: { id, name }, nodes: [] }) as unknown as RemoteTree;

  it('from the storage locations first; a parked list only where they lack it', () => {
    const synced = [remote('list:a', 'from the place')];
    const passive = [remote('list:a', 'parked'), remote('list:b', 'parked')];
    expect(allRemotes(synced, passive).map((r) => [r.machine.id, r.machine.name])).toEqual([
      ['list:a', 'from the place'],
      ['list:b', 'parked'],
    ]);
  });
});

describe("the quick list's shortcut", () => {
  function parts(over: Partial<QuickListParts> = {}) {
    const sent: ToViewMessage[] = [];
    const all: QuickListParts = {
      popups: () => [],
      inPopup: false,
      openPopup: vi.fn(() => Promise.resolve()),
      treeInFront: () => Promise.resolve(false),
      showTreeWindow: vi.fn(() => Promise.resolve()),
      toTreeWindow: (message) => sent.push(message),
      ...over,
    };
    return { all, sent };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('closes an open popup, and nothing else', async () => {
    const closed: ToViewMessage[] = [];
    const { all, sent } = parts({ popups: () => [{ postMessage: (m) => closed.push(m) }] });
    toggleQuickList(all);
    await settle();
    expect(closed).toEqual([{ type: 'close-quick-list' }]);
    expect(sent).toEqual([]);
  });

  it('in the popup when so set, at once', () => {
    const { all } = parts({ inPopup: true });
    toggleQuickList(all);
    expect(all.openPopup).toHaveBeenCalled();
    expect(all.showTreeWindow).not.toHaveBeenCalled();
  });

  it('in the tree window when the popup cannot open, or is not wanted', async () => {
    const refused = parts({ inPopup: true, openPopup: () => Promise.reject(new Error('no')) });
    toggleQuickList(refused.all);
    await settle();
    expect(refused.sent).toEqual([{ type: 'quick-list', toggle: false }]);
    // The tree window in front: the list there closes again.
    const front = parts({ treeInFront: () => Promise.resolve(true) });
    toggleQuickList(front.all);
    await settle();
    expect(front.all.showTreeWindow).toHaveBeenCalled();
    expect(front.sent).toEqual([{ type: 'quick-list', toggle: true }]);
  });
});

describe('the diagnostic file', () => {
  const storable = { storableNodes: (nodes: Iterable<TreeNode>) => [...nodes] };

  it('leaves out private lists, and only what it is told to', () => {
    const tree = sample();
    const leftOut = inPrivateList(tree.map, (id) => id === listId('secret'));
    const file = diagnosticsFile([], tree.all(), storable, {
      version: '1',
      userAgent: 'test',
      now: 5,
      leftOut,
    });
    expect(JSON.stringify(file.tree)).not.toContain('"st"');
    expect(file).toMatchObject({ createdAt: 5, version: '1', userAgent: 'test', entries: [] });
    const all = diagnosticsFile([], tree.all(), storable, { version: '1', userAgent: '', now: 0 });
    expect(JSON.stringify(all.tree)).toContain('"st"');
  });
});
