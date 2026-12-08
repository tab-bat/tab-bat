import { describe, expect, it } from 'vitest';
import { readImportFile } from '../backup';
import { MAX_BACKUP_NODES, MAX_DEPTH } from '../limits';
import { LONG_TEST_MS, withinBudget } from '../test/large';
import type { NoteNode, TabNode, TreeNode, WindowNode } from '../tree/types';
import { isBookmarksHtml } from './bookmarks';
import { convertOneTabHtml, isOneTabHtml, parseOneTabHtml } from './onetab-html';

/** A tab row as OneTab writes it. */
const tab = (url: string, title: string, indent = 0, extra = '') =>
  `<div class="tab" style="padding-inline-start: ${indent}px;"><a class="tabLink" dir="auto" href="${url}">${title}</a>${extra}</div>`;

/** A group as OneTab writes it; `count` beside the title for a named group. */
const group = (title: string, rows: string[], { count = true, inner = '' } = {}) => `
    <div class="tabGroup">
      <div class="tabGroupHeader">
        <div class="tabGroupHeaderRow">
          <div class="tabGroupTitleText"><span dir="auto">${title}</span></div>
          ${count ? `<div class="tabCountInline">${rows.length} Tabs</div>` : ''}
        </div>
        <div class="createdDate">Created 12/6/26, 10:58:23 PM</div>
      </div>
      ${inner}
      <div class="tabList">${rows.join('')}</div>
    </div>`;

/** A synthetic export, shaped like OneTab's (a style sheet, a header, the groups). */
const page = (groups: string[]) => `<!DOCTYPE html>
<html dir="ltr">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
  <title>OneTab Export</title>
  <style>.tabGroup { margin-top: 16px; } .tabLink { color: #1a0dab; }</style>
</head>
<body>
  <div id="contentAreaDiv">
    <div id="headerText">Total: 7 tabs</div>
    <div id="tabGroupsDiv">${groups.join('')}</div>
  </div>
</body>
</html>`;

const EXPORT = page([
  group('Reading &amp; more', [
    tab('https://a.example/?x=1&amp;y=2', 'A &lt;page&gt;'),
    tab('javascript:alert(1)', 'Bookmarklet'),
    tab('https://b.example/', 'B', 0, '<div class="tabNotes">Read\n  this  first</div>'),
  ]),
  group(
    '3 Tabs',
    [
      tab('https://c.example/', 'C'),
      tab('chrome-extension://own/tree.html', 'Tab-Bat 1.2.0'),
      tab('https://d.example/', ''),
    ],
    { count: false },
  ),
  group('Empty', []),
  group('Nested', [
    tab('https://e.example/', 'E'),
    tab('https://f.example/', 'F', 20),
    tab('https://g.example/', 'G', 40),
    tab('https://h.example/', 'H', 20),
    tab('https://i.example/', 'I', 0),
  ]),
]);

const byId = (nodes: TreeNode[]) => new Map(nodes.map((node) => [node.id, node]));

describe('OneTab HTML', () => {
  it('is told apart from bookmark files and text, both ways', () => {
    expect(isOneTabHtml(EXPORT)).toBe(true);
    expect(isBookmarksHtml(EXPORT)).toBe(false);
    const bookmarks = [
      '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
      '<DL><p>',
      '<DT><A HREF="https://a.example/">id="tabGroupsDiv" class="tabLink"</A>',
      '</DL><p>',
    ].join('\n');
    expect(isBookmarksHtml(bookmarks)).toBe(true);
    expect(isOneTabHtml(bookmarks)).toBe(false);
    expect(readImportFile(bookmarks).source).toBe('bookmarks');
    expect(isOneTabHtml('https://a.example/ | A')).toBe(false);
    expect(isOneTabHtml('<html><body><div id="other"></div></body></html>')).toBe(false);
  });

  it('reads each group as a saved window, named unless its title is only its count', () => {
    const file = readImportFile(EXPORT, { ownTreePage: 'chrome-extension://own/tree.html' });
    expect(file.source).toBe('onetab-html');
    // The bookmarklet and Tab-Bat's own tree page.
    expect(file.skipped).toBe(2);
    const nodes = file.backup.nodes;
    const windows = nodes.filter((n): n is WindowNode => n.type === 'window');
    expect(windows.map((w) => w.name)).toEqual(['Reading & more', undefined, 'Nested']);
    const tabs = nodes.filter((n): n is TabNode => n.type === 'tab');
    expect(tabs.slice(0, 4).map((t) => [t.url, t.title])).toEqual([
      ['https://a.example/?x=1&y=2', 'A <page>'],
      ['https://b.example/', 'B'],
      ['https://c.example/', 'C'],
      ['https://d.example/', 'https://d.example/'],
    ]);
    expect(tabs[1]!.note).toBe('Read\nthis first');
    expect(tabs.every((t) => t.chromeTabId === null && !t.active && !t.pinned)).toBe(true);
  });

  it('nests a row indented further than the one before it below that tab', () => {
    const { backup } = convertOneTabHtml(EXPORT, 1000);
    const nodes = byId(backup.nodes);
    const titled = (title: string) =>
      backup.nodes.find((n): n is TabNode => n.type === 'tab' && n.title === title)!;
    const parentTitle = (title: string) => {
      const parent = nodes.get(titled(title).parentId!)!;
      return parent.type === 'tab' ? parent.title : parent.type;
    };
    expect(['E', 'F', 'G', 'H', 'I'].map(parentTitle)).toEqual(['window', 'E', 'F', 'E', 'window']);
  });

  it('takes headings and notes inside a group as notes in the window', () => {
    const inner = [
      '<div class="innerGroupBlock">',
      '<div class="innerGroupTitleText">Part one</div>',
      '<div class="innerGroupNotes">Some words\nmore words</div>',
      '</div>',
    ].join('');
    const text = page([
      group('With notes', [tab('https://a.example/', 'A')], { inner }),
      group('Note after a heading-less group', [
        tab('https://b.example/', 'B'),
        '<div class="innerGroupNotes">Loose note</div>',
      ]),
    ]);
    const { backup } = convertOneTabHtml(text, 1000);
    const nodes = byId(backup.nodes);
    const windows = backup.nodes.filter((n): n is WindowNode => n.type === 'window');
    const kids = (w: WindowNode) => w.children.map((id) => nodes.get(id)!);
    expect(kids(windows[0]!).map((n) => n.type)).toEqual(['note', 'tab']);
    expect((kids(windows[0]!)[0] as NoteNode).text).toBe('Part one\nSome words\nmore words');
    expect(kids(windows[1]!).map((n) => n.type)).toEqual(['tab', 'note']);
    expect((kids(windows[1]!)[1] as NoteNode).text).toBe('Loose note');
  });

  it('keeps a group out whose tabs all stay out, and counts its notes', () => {
    const inner = '<div class="innerGroupTitleText">Heading</div>';
    const { groups, skipped } = parseOneTabHtml(
      page([group('Only code', [tab('javascript:x', 'X')], { inner })]),
    );
    expect(groups).toEqual([]);
    expect(skipped).toBe(2);
  });

  it('reads damaged pages without throwing', () => {
    for (const text of [
      '<div id="tabGroupsDiv"><a class="tabLink" href="https://a.example/">no group</a>',
      '<div id="tabGroupsDiv"><div class="tabGroup"><div class="tabGroupTitleText">T',
      '<div id="tabGroupsDiv"><div class="tabGroup"><div class="tab" style="padding-inline-start: 9px"><a class="tabLink" href="https://a.example/">A',
      `<div id="tabGroupsDiv" class="tabLink">${'<div '.repeat(10_000)}`,
    ]) {
      expect(() => parseOneTabHtml(text)).not.toThrow();
    }
    const { groups } = parseOneTabHtml(
      '<div id="tabGroupsDiv"><div class="tabGroup"><div class="tab"><a class="tabLink" href="https://a.example/">A',
    );
    // The link's end is missing: its title is empty, the address kept.
    expect(groups).toEqual([{ entries: [{ url: 'https://a.example/', title: '' }] }]);
  });

  it(
    'reads many opening tags that share one end tag in one pass, each with its own text',
    () => {
      const n = 40_000;
      const links = `<div id="tabGroupsDiv"><div class="tabGroup"><div class="tab">${'<a class="tabLink" href="https://a.example/">x'.repeat(n)}</a>`;
      const notes = `<div id="tabGroupsDiv"><div class="tabGroup"><a class="tabLink" href="https://a.example/">A</a>${'<div class="tabNotes">x'.repeat(n)}</div>`;
      // Read in one pass this takes well under a second; read again for each tag, a minute.
      const fromLinks = withinBudget('links', 2000, () => parseOneTabHtml(links));
      const fromNotes = withinBudget('notes', 2000, () => parseOneTabHtml(notes));
      // Each link's title is its own text, not the rest of the file up to the one end tag.
      const entries = fromLinks.groups.flatMap((g) => g.entries);
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) expect(entry).toMatchObject({ title: 'x' });
      expect(fromNotes.groups[0]?.entries[0]).toMatchObject({ url: 'https://a.example/' });
      expect(JSON.stringify(fromNotes.groups).length).toBeLessThan(notes.length);
    },
    LONG_TEST_MS,
  );

  it('reads a large page in one pass, no more than a backup may hold and not too deep', () => {
    const rows: string[] = [];
    for (let i = 0; i < MAX_BACKUP_NODES + 50; i++) {
      rows.push(tab(`https://example.com/${i}`, `Page ${i}`, i < 1000 ? i : 0));
    }
    const text = page([group('Big', rows)]);
    const started = Date.now();
    const { backup, skipped } = convertOneTabHtml(text);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(backup.nodes.length).toBeLessThanOrEqual(MAX_BACKUP_NODES);
    const tabs = backup.nodes.filter((n): n is TabNode => n.type === 'tab');
    expect(tabs.length + skipped).toBe(MAX_BACKUP_NODES + 50);
    const nodes = byId(backup.nodes);
    let deepest = 0;
    for (const tab of tabs.slice(0, 1000)) {
      let depth = 0;
      for (let node: TreeNode | undefined = tab; node?.parentId; node = nodes.get(node.parentId)) {
        depth++;
      }
      deepest = Math.max(deepest, depth);
    }
    expect(deepest).toBeLessThanOrEqual(MAX_DEPTH);
  });
});
