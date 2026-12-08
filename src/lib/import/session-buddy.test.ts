import { describe, expect, it } from 'vitest';
import { createBackup, readImportFile } from '../backup';
import { MAX_BACKUP_NODES } from '../limits';
import type { TreeNode } from '../tree/types';
import { TestTree } from '../tree/test-tree';
import { convertSessionBuddy, isSessionBuddyExport } from './session-buddy';

/** The tree as text: sections, windows, groups and tabs, in order. */
function outline(nodes: readonly TreeNode[]): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const lines: string[] = [];
  const visit = (id: string, depth: number) => {
    const node = byId.get(id)!;
    const text =
      node.type === 'window'
        ? `window ${node.name ?? ''}`
        : node.type === 'tab'
          ? `tab ${node.title} ${node.url}${node.pinned ? ' pinned' : ''}${node.active ? ' active' : ''}`
          : node.type === 'group'
            ? `group ${node.color}`
            : node.type === 'separator'
              ? `section ${node.text ?? ''}`
              : node.type;
    if (node.type !== 'root') lines.push(`${'  '.repeat(depth)}${text}`.trimEnd());
    for (const child of node.children) visit(child, node.type === 'root' ? 0 : depth + 1);
  };
  visit('root', 0);
  return lines;
}

const EXPORT = {
  collections: [
    {
      title: 'Furry friends',
      folders: [
        {
          title: 'Dogs',
          type: 'normal',
          incognito: false,
          links: [
            {
              title: 'Shepherd',
              url: 'https://en.wikipedia.org/wiki/German_Shepherd',
              pinned: true,
            },
            { title: 'Lab', url: 'https://lab.example/', groupId: 7 },
            { title: 'Lab 2', url: 'https://lab2.example/', groupId: 7, active: true },
            { title: 'Other', url: 'https://other.example/', groupId: 9 },
            { title: 'Run', url: 'javascript:alert(1)' },
            { url: 'https://untitled.example/', groupId: -1 },
            { title: 'Marked', url: 'https://marked.example/', incognito: true },
          ],
        },
        {
          title: 'Secret',
          incognito: true,
          links: [{ title: 'Private', url: 'https://private.example/' }],
        },
        { links: [{ title: 'Cat', url: 'https://cat.example/' }] },
      ],
    },
    {
      folders: [{ title: 'Loose', links: [{ title: 'L', url: 'https://loose.example/' }] }],
    },
  ],
};

describe('Session Buddy', () => {
  it('is recognised by its collections and folders, not a Tab-Bat file', () => {
    expect(isSessionBuddyExport(EXPORT)).toBe(true);
    expect(isSessionBuddyExport({ sessions: [{ windows: [] }] })).toBe(true);
    expect(isSessionBuddyExport({ collections: [] })).toBe(false);
    expect(isSessionBuddyExport({ collections: [{ title: 'x' }] })).toBe(false);
    // One collection of the right shape is enough; the converter passes over the rest.
    expect(isSessionBuddyExport({ collections: ['x', { folders: [] }] })).toBe(true);
    expect(isSessionBuddyExport([{ type: 2000 }])).toBe(false);
    expect(isSessionBuddyExport(null)).toBe(false);
    const own = createBackup(new TestTree().nodes.values(), 1);
    expect(isSessionBuddyExport({ ...own, collections: [{ folders: [] }] })).toBe(false);
  });

  it('collections become sections, folders windows, groups grey groups; private ones stay out', () => {
    const { backup, skipped } = convertSessionBuddy(EXPORT, 1000);
    // The collection without a title comes first: after a section it would be in it.
    expect(outline(backup.nodes)).toEqual([
      'window Loose',
      '  tab L https://loose.example/',
      'section Furry friends',
      'window Dogs',
      '  tab Shepherd https://en.wikipedia.org/wiki/German_Shepherd pinned',
      '  group grey',
      '    tab Lab https://lab.example/',
      '    tab Lab 2 https://lab2.example/ active',
      '  group grey',
      '    tab Other https://other.example/',
      '  tab https://untitled.example/ https://untitled.example/',
      'window',
      '  tab Cat https://cat.example/',
    ]);
    expect(JSON.stringify(backup.nodes)).not.toContain('private.example');
    expect(JSON.stringify(backup.nodes)).not.toContain('marked.example');
    // The bookmarklet, the private window's tab and the tab marked private.
    expect(skipped).toBe(3);
  });

  it('reads the older names: sessions, windows, tabs', () => {
    const { backup } = convertSessionBuddy({
      sessions: [{ name: 'Old', windows: [{ tabs: [{ url: 'https://x.example/', title: 'X' }] }] }],
    });
    expect(outline(backup.nodes)).toEqual(['section Old', 'window', '  tab X https://x.example/']);
  });

  it('leaves out what is not of the right type', () => {
    const { backup, skipped } = convertSessionBuddy({
      collections: [
        'x',
        { folders: ['y', { links: [null, { url: 5 }, { url: 'https://ok.example/', title: 3 }] }] },
      ],
    });
    expect(outline(backup.nodes)).toEqual([
      'window',
      '  tab https://ok.example/ https://ok.example/',
    ]);
    expect(skipped).toBe(2);
  });

  it('is read by the import as Session Buddy', () => {
    const file = readImportFile(JSON.stringify(EXPORT, null, 2));
    expect(file.source).toBe('session-buddy');
    expect(file.backup.nodes.filter((n) => n.type === 'window')).toHaveLength(3);
  });

  it('at the limit, a tab whose new group no longer fits goes into the window', () => {
    // Root, window and group A, then tabs of A up to one node below the limit.
    const inA = MAX_BACKUP_NODES - 4;
    const links = [
      ...Array.from({ length: inA }, (_, i) => ({ url: `https://a.example/${i}`, groupId: 1 })),
      { title: 'B', url: 'https://b.example/', groupId: 2 },
    ];
    const { backup, skipped } = convertSessionBuddy({ collections: [{ folders: [{ links }] }] });
    expect(backup.nodes).toHaveLength(MAX_BACKUP_NODES);
    expect(skipped).toBe(0);
    const window = backup.nodes.find((node) => node.type === 'window')!;
    const last = backup.nodes.at(-1)!;
    expect(last.type === 'tab' && last.url).toBe('https://b.example/');
    expect(last.parentId).toBe(window.id);
    expect(backup.nodes.filter((node) => node.type === 'group')).toHaveLength(1);
  });

  it("leaves out Tab-Bat's tree window, this one's and another Tab-Bat's, and counts it", () => {
    const own = 'chrome-extension://own/tree.html';
    const data = {
      collections: [
        {
          folders: [
            {
              type: 'popup',
              links: [{ url: own, title: 'Tab-Bat 1.2.0' }],
            },
            {
              type: 'popup',
              links: [{ url: 'chrome-extension://other/tree.html?x', title: 'Tab-Bat' }],
            },
            {
              type: 'normal',
              links: [
                { url: `${own}#list`, title: 'Anything' },
                { url: 'chrome-extension://other/tree.html', title: 'Another tree' },
                { url: 'chrome-extension://own/options.html', title: 'Tab-Bat – Settings' },
                { url: 'https://a.example/', title: 'A' },
              ],
            },
          ],
        },
      ],
    };
    const { backup, skipped } = convertSessionBuddy(data, 1000, { ownTreePage: own });
    expect(outline(backup.nodes)).toEqual([
      'window',
      '  tab Another tree chrome-extension://other/tree.html',
      '  tab Tab-Bat – Settings chrome-extension://own/options.html',
      '  tab A https://a.example/',
    ]);
    expect(skipped).toBe(3);
    // Without the own address, the title tells Tab-Bat's tree page.
    expect(convertSessionBuddy(data, 1000).skipped).toBe(2);
    const file = readImportFile(JSON.stringify(data), { ownTreePage: own });
    expect(file.skipped).toBe(3);
  });
});
