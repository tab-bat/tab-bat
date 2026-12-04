import { describe, expect, it } from 'vitest';
import { readImportFile } from '../backup';
import { MAX_BACKUP_NODES } from '../limits';
import { parseMarkdown } from '../tree/markdown';
import type { TabNode, WindowNode } from '../tree/types';
import { convertOneTab, isOneTabText, oneTabItems, parseOneTab } from './onetab';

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
      [
        { url: 'https://a.example/', title: 'A page' },
        { url: 'https://b.example/path?x=1', title: 'Title | with | bars' },
      ],
      [
        { url: 'https://c.example/', title: '' },
        { url: 'https://d.example/', title: '' },
      ],
      [{ url: 'https://e.example/', title: 'E' }],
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
      groups: [[{ url: 'https://ok.example/', title: 'ok' }]],
      skipped: 4,
    });
  });

  it('one odd line among many does not refuse the list: it is skipped and counted', () => {
    const text = [
      'My tabs',
      'https://a.example/ | A',
      'https://b.example/some page | Space in the address',
      'https://c.example/ | C',
      'https://d.example/ | D',
    ].join('\n');
    expect(isOneTabText(text)).toBe(true);
    expect(isOneTabText(text, { titles: true })).toBe(true);
    const { groups, skipped } = parseOneTab(text);
    expect(groups.flat().map((link) => link.title)).toEqual(['A', 'C', 'D']);
    expect(skipped).toBe(2);
    const file = readImportFile(text);
    expect(file.source).toBe('onetab');
    expect(file.skipped).toBe(2);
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

  it('reads a single line with a huge title or many spaces in one pass', () => {
    const title = `${' '.repeat(100_000)}x${' '.repeat(100_000)}|`;
    const started = Date.now();
    expect(isOneTabText(`https://a.example/ |${title}`)).toBe(true);
    expect(isOneTabText(`https://a.example/${' '.repeat(100_000)}y`)).toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
