import { describe, expect, it } from 'vitest';
import { readImportFile } from '../backup';
import { MAX_BACKUP_NODES } from '../limits';
import { parseMarkdown } from '../tree/markdown';
import type { TabNode, WindowNode } from '../tree/types';
import {
  convertOneTab,
  isOneTabLink,
  isOneTabText,
  oneTabItems,
  parseOneTab,
  type OneTabEntry,
} from './onetab';

const titleOf = (entry: OneTabEntry) => (isOneTabLink(entry) ? entry.title : entry.text);

const EXPORT = [
  'https://a.example/ | A page',
  'https://b.example/path?x=1 | Title | with | bars',
  '',
  'https://c.example/ | ',
  'https://d.example/',
  'javascript:alert(1) | Bookmarklet',
  '',
  '',
  'https://e.example/ | E',
  '',
].join('\n');

describe('OneTab text', () => {
  it('reads groups between empty lines, titles up to the line end, bars inside kept', () => {
    const { groups, skipped } = parseOneTab(EXPORT);
    expect(groups).toEqual([
      {
        entries: [
          { url: 'https://a.example/', title: 'A page' },
          { url: 'https://b.example/path?x=1', title: 'Title | with | bars' },
        ],
      },
      {
        entries: [
          { url: 'https://c.example/', title: '' },
          { url: 'https://d.example/', title: '' },
        ],
      },
      { entries: [{ url: 'https://e.example/', title: 'E' }] },
    ]);
    expect(skipped).toBe(1);
  });

  it('reads Windows and old Mac line endings the same way', () => {
    expect(parseOneTab(EXPORT.replace(/\n/g, '\r\n'))).toEqual(parseOneTab(EXPORT));
    expect(parseOneTab(EXPORT.replace(/\n/g, '\r'))).toEqual(parseOneTab(EXPORT));
  });

  it('skips addresses that run code or show made-up content', () => {
    const text = [
      'javascript:void(0) | a',
      'JavaScript:alert(1) | b',
      'data:text/html,<b>x</b> | c',
      'vbscript:x | d',
      'https://ok.example/ | ok',
    ].join('\n');
    expect(parseOneTab(text)).toEqual({
      groups: [{ entries: [{ url: 'https://ok.example/', title: 'ok' }] }],
      skipped: 4,
    });
  });

  it('one odd line among many does not refuse the list: it is skipped and counted', () => {
    const text = [
      'https://a.example/ | A',
      'https://b.example/some page | Space in the address',
      'https://c.example/ | C',
      'https://d.example/ | D',
    ].join('\n');
    expect(isOneTabText(text)).toBe(true);
    expect(isOneTabText(text, { titles: true })).toBe(true);
    const { groups, skipped } = parseOneTab(text);
    expect(groups.flatMap((group) => group.entries).map(titleOf)).toEqual(['A', 'C', 'D']);
    expect(skipped).toBe(1);
    const file = readImportFile(text);
    expect(file.source).toBe('onetab');
    expect(file.skipped).toBe(1);
  });

  it('takes a group copied from OneTab with its title and note as name and note', () => {
    const text = [
      'Reading list',
      'For the weekend',
      'https://a.example/ | A',
      'https://b.example/ | B',
      'A line in between',
      '',
      'Only a title',
      'https://c.example/ | C',
      '',
      'One',
      'Two',
      'Three',
      'https://d.example/ | D',
      '',
      'A heading without addresses',
      '',
      'https://e.example/ | E',
    ].join('\n');
    expect(isOneTabText(text)).toBe(true);
    expect(isOneTabText(text, { titles: true })).toBe(true);
    const { groups, skipped } = parseOneTab(text);
    expect(groups).toEqual([
      {
        name: 'Reading list',
        entries: [
          { text: 'For the weekend' },
          { url: 'https://a.example/', title: 'A' },
          { url: 'https://b.example/', title: 'B' },
        ],
      },
      { name: 'Only a title', entries: [{ url: 'https://c.example/', title: 'C' }] },
      { name: 'One', entries: [{ text: 'Two' }, { url: 'https://d.example/', title: 'D' }] },
      { entries: [{ url: 'https://e.example/', title: 'E' }] },
    ]);
    // The line between the tabs, the third head line and the heading without addresses.
    expect(skipped).toBe(3);

    const { backup } = convertOneTab(text, 1000);
    const windows = backup.nodes.filter((n): n is WindowNode => n.type === 'window');
    expect(windows.map((w) => w.name)).toEqual(['Reading list', 'Only a title', 'One', undefined]);
    const first = windows[0]!.children.map((id) => backup.nodes.find((n) => n.id === id)!);
    expect(first.map((n) => n.type)).toEqual(['note', 'tab', 'tab']);
    expect(first[0]).toMatchObject({ type: 'note', text: 'For the weekend' });

    const { items } = oneTabItems(text);
    expect(items[0]).toMatchObject({
      kind: 'window',
      text: 'Reading list',
      children: [
        { kind: 'note', text: 'For the weekend' },
        { kind: 'tab', url: 'https://a.example/', text: 'A' },
        { kind: 'tab', url: 'https://b.example/', text: 'B' },
      ],
    });
    expect(items[3]!.text).toBeUndefined();
  });

  it('keeps a title whose group has only addresses that run code out, and counts it', () => {
    const { groups, skipped } = parseOneTab(
      ['Title', 'Note', 'javascript:x | a', '', 'https://a.example/'].join('\n'),
    );
    expect(groups).toEqual([{ entries: [{ url: 'https://a.example/', title: '' }] }]);
    // The address and the note; the name goes with its window.
    expect(skipped).toBe(2);
  });

  it("leaves out Tab-Bat's own tree page and counts it", () => {
    const own = 'chrome-extension://abc/tree.html';
    const text = [
      `${own} | Tab-Bat`,
      'https://a.example/ | A',
      'moz-extension://x/tree.html#y | Tab-Bat 1.2.0',
    ].join('\n');
    const { groups, skipped } = parseOneTab(text, { ownTreePage: own });
    expect(groups.flatMap((g) => g.entries).map(titleOf)).toEqual(['A']);
    expect(skipped).toBe(2);
    expect(oneTabItems(text, { ownTreePage: own }).skipped).toBe(2);
  });

  it('is recognised when most lines are addresses, with a title for the paste', () => {
    expect(isOneTabText(EXPORT)).toBe(true);
    expect(isOneTabText(EXPORT, { titles: true })).toBe(true);
    expect(isOneTabText('https://a.example/\nhttps://b.example/')).toBe(true);
    expect(isOneTabText('https://a.example/\nhttps://b.example/', { titles: true })).toBe(false);
    expect(isOneTabText('- [A](https://a.example/)')).toBe(false);
    // Half the lines or fewer: other text that happens to hold an address.
    expect(isOneTabText('https://a.example/ | A\nSome words')).toBe(false);
    expect(isOneTabText('Dear all,\nsee https://a.example/ | A\nhttps://b.example/\nBye')).toBe(
      false,
    );
    expect(isOneTabText('Note: something | else')).toBe(false);
    expect(isOneTabText('')).toBe(false);
    expect(isOneTabText('\n\n')).toBe(false);
    // Only addresses that run code: nothing to import, so not taken for OneTab's list.
    expect(isOneTabText('javascript:x | a')).toBe(false);
    expect(isOneTabText('{"url": "https://a.example/ | x"}')).toBe(false);
    expect(isOneTabText('<!DOCTYPE NETSCAPE-Bookmark-file-1>')).toBe(false);
  });

  it('becomes unnamed saved windows with tabs titled, or by their address', () => {
    const { backup, skipped } = convertOneTab(EXPORT, 1000);
    expect(skipped).toBe(1);
    const windows = backup.nodes.filter((n): n is WindowNode => n.type === 'window');
    expect(windows).toHaveLength(3);
    expect(windows.every((w) => w.name === undefined && w.chromeWindowId === null)).toBe(true);
    const tabs = backup.nodes.filter((n): n is TabNode => n.type === 'tab');
    expect(tabs.map((tab) => tab.title)).toEqual([
      'A page',
      'Title | with | bars',
      'https://c.example/',
      'https://d.example/',
      'E',
    ]);
    expect(tabs.every((tab) => tab.chromeTabId === null)).toBe(true);
  });

  it('is read by the import as OneTab, and the file passes its checks', () => {
    const file = readImportFile(EXPORT);
    expect(file.source).toBe('onetab');
    expect(file.skipped).toBe(1);
    expect(file.backup.nodes.filter((n) => n.type === 'tab')).toHaveLength(5);
  });

  it('reads a plain list of addresses the same way, but not as OneTab', () => {
    const file = readImportFile('https://a.example/\nhttps://b.example/\njavascript:x');
    expect(file.source).toBe('addresses');
    expect(file.skipped).toBe(1);
    expect(file.backup.nodes.filter((n) => n.type === 'tab')).toHaveLength(2);
  });

  it('pastes as windows; a plain list of addresses still pastes as before', () => {
    const { items, skipped } = oneTabItems(EXPORT);
    expect(skipped).toBe(1);
    expect(items.map((item) => item.kind)).toEqual(['window', 'window', 'window']);
    expect(items[0]!.children.map((tab) => [tab.url, tab.text])).toEqual([
      ['https://a.example/', 'A page'],
      ['https://b.example/path?x=1', 'Title | with | bars'],
    ]);
    // Without titles the paste goes the Markdown way, which reads addresses as tabs.
    const plain = 'https://a.example/\nhttps://b.example/';
    expect(isOneTabText(plain, { titles: true })).toBe(false);
    expect(parseMarkdown(plain).map((item) => item.kind)).toEqual(['tab', 'tab']);
  });

  it('reads a very long file in time, and no more than a backup may hold', () => {
    const lines: string[] = [];
    for (let i = 0; i < MAX_BACKUP_NODES + 50; i++) {
      lines.push(`https://example.com/page/${i} | Page ${i}`);
      if (i % 100 === 99) lines.push('');
    }
    const started = Date.now();
    const { backup, skipped } = convertOneTab(lines.join('\r\n'));
    expect(Date.now() - started).toBeLessThan(5000);
    expect(backup.nodes.length).toBeLessThanOrEqual(MAX_BACKUP_NODES);
    const tabs = backup.nodes.filter((n) => n.type === 'tab').length;
    expect(tabs + skipped).toBe(MAX_BACKUP_NODES + 50);
  });

  it('a CSV file with a header is not taken for a list of addresses', () => {
    const csv = 'url,title\nhttps://a.example,A\nhttps://b.example,B\n';
    expect(isOneTabText(csv)).toBe(false);
    expect(isOneTabText('"url","title"\r\nhttps://a.example,A\r\n')).toBe(false);
    expect(() => readImportFile(csv)).toThrow();
    // A first line with a comma, but no address with one: a window's name, as before.
    const named = parseOneTab('Work, part 2\nhttps://a.example/\nhttps://b.example/');
    expect(named.groups.map((group) => group.name)).toEqual(['Work, part 2']);
    expect(isOneTabText('Work, part 2\nhttps://a.example/\nhttps://b.example/')).toBe(true);
    // Addresses with a comma in them, without such a header, stay a list.
    expect(isOneTabText('https://maps.example/@48.1,11.5,15z\nhttps://b.example/')).toBe(true);
    // With titles it is OneTab's text, whatever its head.
    expect(isOneTabText('Links, mine\nhttps://a.example/a,b | A')).toBe(true);
  });

  it('reads a single line with a huge title or many spaces in one pass', () => {
    const title = `${' '.repeat(100_000)}x${' '.repeat(100_000)}|`;
    const started = Date.now();
    expect(isOneTabText(`https://a.example/ |${title}`)).toBe(true);
    expect(isOneTabText(`https://a.example/${' '.repeat(100_000)}y`)).toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
