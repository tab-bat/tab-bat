import { describe, expect, it } from 'vitest';
import { createBackup, readImportFile } from '../backup';
import { TestTree, listId } from '../tree/test-tree';
import { PRIVATE_LIST, type TabNode, type TreeNode } from '../tree/types';
import { convertBookmarks, isBookmarksHtml, parseBookmarks, toBookmarksHtml } from './bookmarks';

const labels = { title: 'Tab-Bat 2026-11-21', archive: 'Archive' };

/** The tree as text: windows with their tabs, groups and sections, in order. */
function outline(nodes: readonly TreeNode[]): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const lines: string[] = [];
  const visit = (id: string, depth: number) => {
    const node = byId.get(id)!;
    const text =
      node.type === 'window'
        ? `window ${node.name ?? ''}`
        : node.type === 'tab'
          ? `tab ${node.title} ${node.url}${node.note ? ` (${node.note})` : ''}`
          : node.type === 'group'
            ? `group ${node.title ?? ''}`
            : node.type === 'separator'
              ? `section ${node.text ?? ''}`
              : node.type;
    if (node.type !== 'root') lines.push(`${'  '.repeat(depth)}${text}`);
    for (const child of node.children) visit(child, node.type === 'root' ? 0 : depth + 1);
  };
  visit('root', 0);
  return lines;
}

function sample() {
  const t = new TestTree();
  t.window('w1', { name: 'Work', chromeWindowId: 3 });
  t.tab('a', 'w1', { title: 'Wiki <internal>', url: 'https://wiki.example/?a=1&b=2' });
  t.tab('a1', 'a', { title: 'Subpage', url: 'https://wiki.example/sub', note: 'read' });
  t.group('g', 'w1', { title: 'Research' });
  t.tab('b', 'g', { title: 'Source', url: 'https://b.example/' });
  t.note('n', 'w1', { text: 'Note stays out' });
  t.separator('s', 'root', { text: 'Holiday' });
  t.window('w2', { name: 'Trip' });
  t.tab('c', 'w2', { title: 'Train', url: 'https://rail.example/' });
  t.window('old', { archivedAt: 5 });
  t.tab('d', 'old', { title: 'Old', url: 'https://old.example/' });
  return t;
}

describe('bookmarks out', () => {
  it('windows, groups and sections as folders, notes as descriptions, escaped', () => {
    const html = toBookmarksHtml(createBackup(sample().nodes.values(), 1000), labels);
    expect(html).toContain('<!DOCTYPE NETSCAPE-Bookmark-file-1>');
    expect(html).toContain('<DT><H3 ADD_DATE="1">Work</H3>');
    expect(html).toContain(
      '<A HREF="https://wiki.example/?a=1&amp;b=2" ADD_DATE="1">Wiki &lt;internal&gt;</A>',
    );
    expect(html).toContain('<DD>read');
    expect(html).toContain('<H3 ADD_DATE="1">Research</H3>');
    expect(html).not.toContain('Note stays out');
  });

  it('private lists and private windows never go into the file', () => {
    const t = sample();
    t.window('p', { listId: PRIVATE_LIST, chromeWindowId: 9 });
    t.tab('pt', 'p', { title: 'Private', url: 'https://private.example/' });
    t.window('sec', { listId: listId('secret') });
    t.tab('st', 'sec', { title: 'Secret', url: 'https://secret.example/' });
    const backup = createBackup(t.nodes.values(), 1000, [
      { id: listId('main'), name: 'Main' },
      { id: listId('secret'), name: 'Secret', private: true },
    ]);
    const html = toBookmarksHtml(backup, labels);
    expect(html).not.toContain('private.example');
    expect(html).not.toContain('secret.example');
  });

  it('addresses that run code stay out of the file, their sub-tabs go in', () => {
    const t = sample();
    t.tab('js', 'w1', { title: 'Bookmarklet', url: 'javascript:alert(1)' });
    t.tab('js1', 'js', { title: 'Below', url: 'https://below.example/' });
    t.tab('ctl', 'w1', { title: 'Hidden', url: '\u0001java	script:alert(2)' });
    t.tab('data', 'w1', { title: 'Data', url: 'data:text/html,x' });
    const html = toBookmarksHtml(createBackup(t.nodes.values(), 1000), labels);
    expect(html).not.toMatch(/script:|data:/i);
    expect(html).toContain('https://below.example/');
  });

  it('a round trip keeps windows, tabs, notes, groups, sections and the archive', () => {
    const html = toBookmarksHtml(createBackup(sample().nodes.values(), 1000), labels);
    const { backup, skipped } = convertBookmarks(html, 2000);
    expect(skipped).toBe(0);
    expect(outline(backup.nodes)).toEqual([
      'window Work',
      '  tab Wiki <internal> https://wiki.example/?a=1&b=2',
      // Sub-tabs follow their tab: bookmarks have no children.
      '  tab Subpage https://wiki.example/sub (read)',
      '  group Research',
      '    tab Source https://b.example/',
      'section Holiday',
      'window Trip',
      '    tab Train https://rail.example/'.replace('    ', '  '),
      'window ',
      '  tab Old https://old.example/',
    ]);
    // Unnamed windows stay unnamed, the archive stays the archive.
    const windows = backup.nodes.filter((n) => n.type === 'window');
    expect(windows.map((w) => [w.name, w.archivedAt !== undefined])).toEqual([
      ['Work', false],
      ['Trip', false],
      [undefined, true],
    ]);
  });
});

describe('bookmarks in', () => {
  /** As Chrome writes it: a bar with loose bookmarks and a folder, another folder. */
  const chrome = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1700000000" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><A HREF="https://a.example/" ADD_DATE="1700000001" ICON="data:image/png;base64,AAA">A &amp; B</A>
        <DT><A HREF="javascript:alert(1)">Bookmarklet</A>
        <DT><A HREF="&#1;java&#9;script:alert(1)">Hidden</A>
        <DT><A HREF="vbscript:x">VB</A>
        <DT><A HREF="blob:https://a.example/1">Blob</A>
        <DT><H3>Projects</H3>
        <DL><p>
            <DT><A HREF="https://p.example/">P</A>
            <DT><H3>Deeper</H3>
            <DL><p>
                <DT><A HREF="https://deep.example/">Deep</A>
            </DL><p>
        </DL><p>
    </DL><p>
    <DT><H3>Other bookmarks</H3>
    <DL><p>
        <DT><A HREF="https://c.example/">C</A>
    </DL><p>
</DL><p>
`;

  it('recognises the file, also without the doctype', () => {
    expect(isBookmarksHtml(chrome)).toBe(true);
    expect(isBookmarksHtml('<DL><p><DT><A HREF="https://a.example/">A</A></DL>')).toBe(true);
    expect(isBookmarksHtml('{"format":"tab-bat-backup"}')).toBe(false);
  });

  it('reads folders, bookmarks and their dates', () => {
    const root = parseBookmarks(chrome);
    const bar = root.children[0] as { title: string; added?: number; children: unknown[] };
    expect(bar.title).toBe('Bookmarks bar');
    expect(bar.added).toBe(1_700_000_000_000);
    expect(bar.children).toHaveLength(6);
  });

  it('a folder with bookmarks is a window, a folder in it a group; bookmarklets stay out', () => {
    const { backup, skipped } = convertBookmarks(chrome, 1);
    expect(skipped).toBe(4);
    expect(outline(backup.nodes)).toEqual([
      'window Bookmarks bar',
      '  tab A & B https://a.example/',
      '  group Projects',
      '    tab P https://p.example/',
      '    tab Deep https://deep.example/',
      'window Other bookmarks',
      '  tab C https://c.example/',
    ]);
    const tab = backup.nodes.find((n) => n.type === 'tab') as TabNode;
    expect(tab.chromeTabId).toBeNull();
  });

  it('goes through the usual import', () => {
    const file = readImportFile(chrome);
    expect(file.source).toBe('bookmarks');
    expect(file.backup.nodes.filter((n) => n.type === 'window')).toHaveLength(2);
  });
});
