import { describe, expect, it } from 'vitest';
import { importBackup } from './backup';
import { privateWindowsAsBackup } from './private-windows';
import { Tree } from './tree/tree';
import { ROOT_ID, type TabNode, type WindowNode } from './tree/types';

describe('privateWindowsAsBackup', () => {
  it('adds private windows to the tree as saved windows with their tabs', () => {
    const data = privateWindowsAsBackup(
      [
        {
          id: 7,
          focused: true,
          tabs: [
            { id: 1, title: 'Bank', url: 'https://bank.example/', active: false },
            { id: 2, title: 'Shop', url: 'https://shop.example/', active: true },
          ],
        },
      ],
      1000,
    );
    const tree = Tree.empty();
    const result = importBackup(tree, data);

    expect(result).toMatchObject({ windows: 1, tabs: 2 });
    const [window] = tree.childrenOf(ROOT_ID) as WindowNode[];
    expect(window).toMatchObject({ chromeWindowId: null, createdAt: 1000 });
    const tabs = tree.childrenOf(window!.id) as TabNode[];
    expect(tabs.map((t) => [t.title, t.url, t.chromeTabId, t.active])).toEqual([
      ['Bank', 'https://bank.example/', null, false],
      ['Shop', 'https://shop.example/', null, true],
    ]);
  });
});
