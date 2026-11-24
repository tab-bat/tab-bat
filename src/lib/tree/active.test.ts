import { describe, expect, it } from 'vitest';
import { autoWindowLabel, tabsOf } from './labels';
import { TreeSync, type BrowserWindow } from './sync';
import { Tree } from './tree';
import { ROOT_ID, type TabNode } from './types';

function win(id: number, pages: string[], active: string): BrowserWindow {
  return {
    id,
    tabs: pages.map((page, i) => ({
      id: id * 100 + i,
      windowId: id,
      url: `https://example.com/${page}`,
      title: page,
      pinned: false,
      active: page === active,
      lastAccessed: 1000 + i,
    })),
  };
}

describe('the front tab of a saved window', () => {
  it('is remembered when the window is saved, and names the window', () => {
    const sync = new TreeSync(Tree.empty());
    sync.syncWindow(win(1, ['a', 'b', 'c'], 'b'));
    const windowId = sync.tree.root.children[0]!;

    sync.saveWindow(windowId);

    const tabs = tabsOf(sync.tree.map, windowId);
    expect(tabs.filter((t) => t.active).map((t) => t.title)).toEqual(['b']);
    expect(autoWindowLabel(tabs, 'active-tab')).toBe('b');
    expect(sync.restorePlan(windowId)).toMatchObject({ kind: 'window' });
    expect(tabs.map((t) => t.lastAccessed)).toEqual([1000, 1001, 1002]);
  });

  it('moves away from a saved tab once another tab of the window is in front', () => {
    const sync = new TreeSync(Tree.empty());
    sync.syncWindow(win(1, ['a', 'b'], 'b'));
    sync.saveTab(sync.nodeOfTab(101)!.id);

    sync.tabActivated(1, 100);

    const tabs = sync.tree.descendantsOf(sync.tree.childrenOf(ROOT_ID)[0]!.id) as TabNode[];
    expect(tabs.map((t) => `${t.title}${t.active ? '*' : ''}`)).toEqual(['a*', 'b']);
  });
});
