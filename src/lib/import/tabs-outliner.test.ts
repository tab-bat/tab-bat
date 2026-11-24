import { beforeAll, describe, expect, it } from 'vitest';
import { setLocale } from '../i18n';
import { importBackup, listWindows, readImportFile, selectWindows } from '../backup';
import { Tree } from '../tree/tree';
import { ROOT_ID, type TabNode, type TreeNode, type WindowNode } from '../tree/types';
import { convertTabsOutliner } from './tabs-outliner';

/** A small export in the shape Tabs Outliner writes, with the same kinds of nodes. */
const sample = [
  { type: 2000, node: { type: 'session', data: { treeId: '1', nextDId: 1, nonDumpedDId: 1 } } },
  [2001, { type: 'savedwin', data: { type: 'normal', rect: '0_0_100_100' } }, [0]],
  [2001, { type: 'win', marks: { relicons: [], customTitle: 'manga' }, data: { id: 5 } }, [82]],
  [
    2001,
    { type: 'tab', data: { id: 6, url: 'https://a.example', title: 'A', active: true } },
    [82, 0],
  ],
  [
    2001,
    { type: 'tab', data: { id: 7, url: 'https://a.example/child', title: 'A child' } },
    [82, 0, 0],
  ],
  [2001, { type: 'tab', data: { id: 8, url: 'https://b.example', title: '' } }, [82, 1]],
  [2001, { type: 'savedwin', marks: { customTitle: 'music' }, data: { closeDate: 1000 } }, [83]],
  [2001, { data: { url: 'https://c.example', title: 'C' } }, [83, 0]],
  [2001, { type: 'textnote', data: { note: 'Note' } }, [83, 1]],
  [2001, { data: { url: 'https://d.example', title: 'D' } }, [83, 1, 0]],
  [2001, { type: 'separatorline', data: { separatorIndx: 0 } }, [89]],
  [2001, { data: { url: 'https://loose.example', title: 'Loose' } }, [90]],
  [2001, { type: 'group', marks: { customTitle: 'Work' } }, [91]],
  [2001, { type: 'savedwin', marks: { customTitle: 'project' } }, [91, 0]],
  [2001, { data: { url: 'https://g.example', title: 'G' } }, [91, 0, 0]],
  [2001, { type: 'unknown-kind' }, [92]],
  { type: 11111, time: 1 },
];

function shape(nodes: TreeNode[], id = ROOT_ID): unknown[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return byId.get(id)!.children.map((childId) => {
    const child = byId.get(childId)!;
    const label =
      child.type === 'window'
        ? `W:${(child as WindowNode).name ?? ''}`
        : child.type === 'note'
          ? `N:${child.text}`
          : child.type === 'separator'
            ? `---${child.text ?? ''}`
            : (child as TabNode).title;
    return child.children.length > 0 ? [label, shape(nodes, childId)] : label;
  });
}

// The expected texts are the English ones, whatever language the machine has.
beforeAll(() => setLocale('en'));

describe('Tabs Outliner import', () => {
  it('converts windows, names and nested tabs', () => {
    const { backup, skipped } = convertTabsOutliner(sample, 0);

    expect(shape(backup.nodes)).toEqual([
      'W:',
      ['W:manga', [['A', ['A child']], 'https://b.example']],
      ['W:music', ['C', ['N:Note', ['D']]]],
      '---',
      ['W:Tabs without a window', ['Loose']],
      // The group became a section after everything outside groups.
      '---Work',
      ['W:project', ['G']],
    ]);
    expect(skipped).toBe(1);
  });

  it('keeps window positions', () => {
    const { backup } = convertTabsOutliner(sample, 0);

    expect(backup.nodes.find((n) => n.id === 'to-0')).toMatchObject({
      bounds: { left: 0, top: 0, width: 100, height: 100 },
    });
    expect(backup.nodes.find((n) => n.id === 'to-82')).not.toHaveProperty('bounds.left');
  });

  it('turns a window nested in another into a window of its own, right after it', () => {
    const nested = [
      sample[0],
      [2001, { type: 'savedwin', marks: { customTitle: 'Outer' } }, [1]],
      [2001, { data: { url: 'https://a.example', title: 'A' } }, [1, 0]],
      [2001, { type: 'savedwin', marks: { customTitle: 'Inner' } }, [1, 1]],
      [2001, { data: { url: 'https://b.example', title: 'B' } }, [1, 1, 0]],
      [2001, { data: { url: 'https://c.example', title: 'C' } }, [1, 2]],
      [2001, { type: 'savedwin', marks: { customTitle: 'After' } }, [2]],
    ];

    const { backup } = convertTabsOutliner(nested, 0);

    expect(shape(backup.nodes)).toEqual([['W:Outer', ['A', 'C']], ['W:Inner', ['B']], 'W:After']);
  });

  it('adds nothing twice when the same export is imported again', () => {
    const tree = Tree.empty();
    let id = 0;
    const { backup } = convertTabsOutliner(sample, 0);
    importBackup(tree, backup, () => `a${++id}`);
    const first = shape([...tree.all()]);

    const again = importBackup(tree, backup, () => `b${++id}`);

    expect(again).toMatchObject({ windows: 0, tabs: 0, merged: 5 });
    expect(shape([...tree.all()])).toEqual(first);
  });

  it('is detected and offered window by window', () => {
    const file = readImportFile(JSON.stringify(sample));

    expect(file.source).toBe('tabs-outliner');
    expect(listWindows(file.backup)).toEqual([
      { id: 'to-0', label: 'Window', named: false, tabs: 0, wasOpen: false, listId: 'main' },
      { id: 'to-82', label: 'manga', named: true, tabs: 3, wasOpen: true, listId: 'main' },
      { id: 'to-83', label: 'music', named: true, tabs: 2, wasOpen: false, listId: 'main' },
      {
        id: 'to-loose-tabs',
        label: 'Tabs without a window',
        named: true,
        tabs: 1,
        wasOpen: false,
        listId: 'main',
      },
      { id: 'to-91.0', label: 'project', named: true, tabs: 1, wasOpen: false, listId: 'main' },
    ]);
  });

  it('keeps only the selected windows', () => {
    const { backup } = convertTabsOutliner(sample, 0);

    const selected = selectWindows(backup, ['to-83']);

    // Sections without a selected window are left out.
    expect(shape(selected.nodes)).toEqual([['W:music', ['C', ['N:Note', ['D']]]]]);
    expect(shape(selectWindows(backup, ['to-91.0']).nodes)).toEqual([
      '---Work',
      ['W:project', ['G']],
    ]);
  });
});

describe('kinds of nodes not read by name', () => {
  it('no address goes lost; a window by its look keeps its name and tabs', () => {
    const file = [
      { type: 2000, node: { type: 'session', data: { treeId: '1', nextDId: 1, nonDumpedDId: 1 } } },
      [
        2001,
        { type: 'waitingwin', marks: { customTitle: 'Later' }, data: { rect: '0_0_10_10' } },
        [0],
      ],
      [2001, { type: 'waitingtab', data: { url: 'https://w.example', title: 'W' } }, [0, 0]],
      [2001, { type: 'attachwaitingtab', data: { url: 'https://x.example', title: 'X' } }, [0, 1]],
      [2001, { type: 'savedtab', data: { url: 'https://y.example', title: 'Y' } }, [0, 2]],
      [2001, { type: 'mystery' }, [1]],
      [
        2001,
        {
          type: 'tab',
          marks: { customTitle: 'my note' },
          data: { url: 'https://z.example', title: 'Z' },
        },
        [1, 0],
      ],
    ];
    const { backup, skipped } = convertTabsOutliner(file, 1);
    const tabs = backup.nodes.filter((n): n is TabNode => n.type === 'tab');
    expect(tabs.map((tab) => tab.url).sort()).toEqual([
      'https://w.example',
      'https://x.example',
      'https://y.example',
      'https://z.example',
    ]);
    const window = backup.nodes.find((n) => n.type === 'window' && n.name === 'Later')!;
    expect(window.children).toHaveLength(3);
    expect(tabs.find((tab) => tab.url === 'https://z.example')!.note).toBe('my note');
    expect(skipped).toBe(1);
  });
});

describe('what a Tabs Outliner tab brings along', () => {
  it('title, own title as note, icon, pin and last use', () => {
    const file = [
      { type: 2000, node: { type: 'session', data: { treeId: '1', nextDId: 1, nonDumpedDId: 1 } } },
      [2001, { type: 'savedwin', data: {} }, [0]],
      [
        2001,
        {
          type: 'savedtab',
          marks: { customTitle: 'Own title' },
          data: {
            url: 'https://t.example',
            title: 'Page title',
            favIconUrl: 'https://t.example/icon.png',
            pinned: true,
            lastAccessed: 12.6,
          },
        },
        [0, 0],
      ],
      [2001, { type: 'savedtab', data: { url: 'https://u.example' } }, [0, 1]],
    ];
    const { backup } = convertTabsOutliner(file, 1);
    const [first, second] = backup.nodes.filter((n): n is TabNode => n.type === 'tab');
    expect(first).toMatchObject({
      url: 'https://t.example',
      title: 'Page title',
      note: 'Own title',
      favIconUrl: 'https://t.example/icon.png',
      pinned: true,
      lastAccessed: 13,
      chromeTabId: null,
    });
    // Without a title the address stands in.
    expect(second).toMatchObject({ url: 'https://u.example', title: 'https://u.example' });
    // And through the import into the tree, too.
    const tree = Tree.empty();
    importBackup(tree, backup, () => crypto.randomUUID());
    const imported = [...tree.all()].find(
      (n): n is TabNode => n.type === 'tab' && n.url === 'https://t.example',
    );
    expect(imported).toMatchObject({ title: 'Page title', note: 'Own title', pinned: true });
  });
});
