/**
 * The bounds of `limits.ts` at the boundaries that missed them: deep trees, slow patterns,
 * sizes, numbers and names from outside. Each test fails without its bound (by time, a
 * thrown overflow, or a value let through).
 */
import { describe, expect, it, vi } from 'vitest';
import { normalizeNodes } from './backup-check';
import { listWindows, readImportFile, readPickedFile, selectWindows } from './backup';
import { decodeEntities, stripTags } from './html-entities';
import { convertBookmarks, parseBookmarks } from './import/bookmarks';
import { convertTabsOutliner } from './import/tabs-outliner';
import { FileLog, parsePackName, ServerLog, type ServerEvents } from './lists/event-log';
import {
  MAX_BACKUP_NODES,
  MAX_DEPTH,
  MAX_DOWNLOAD_BYTES,
  MAX_DROP_HTML_LENGTH,
  MAX_FILE_BYTES,
  MAX_PACK_NUMBER,
  MAX_TEXT_LENGTH,
} from './limits';
import { parseSettingsFile, SETTINGS_FORMAT } from './portable-settings';
import { decodeEnvelope, SyncError } from './sync/format';
import { boundedText, isEntryName, type SyncStore } from './sync/store';
import { parseMultistatus } from './sync/webdav';
import { droppedLinks } from './tree/dropped-links';
import { cleanItems, parseMarkdown, type PastedItem } from './tree/markdown';
import { decodeShareCode } from './tree/share-code';
import { deepChainNodes } from './test/hostile';
import { expectInBudget, LONG_TEST_MS } from './test/large';
import { gzipText, toBase64 } from './sync/format';
import type { TreeNode } from './tree/types';
import { listId, deviceId } from './tree/test-tree';

// Only a budget fails these tests, not the test timeout (see `test/large.ts`).
vi.setConfig({ testTimeout: LONG_TEST_MS });

/** How long a call took, in milliseconds. */
async function timed(run: () => unknown): Promise<number> {
  const started = performance.now();
  await run();
  return performance.now() - started;
}

/** The depth of each node below the root, by walking parents. */
function deepest(nodes: TreeNode[]): number {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  let max = 0;
  for (const node of nodes) {
    let depth = 0;
    for (let at = node; at.parentId !== null; at = byId.get(at.parentId)!) depth++;
    max = Math.max(max, depth);
  }
  return max;
}

/** The depth of pasted items (a loop: they may be deep when the test fails). */
function itemDepth(items: PastedItem[]): number {
  let max = 0;
  const work = items.map((item) => ({ item, depth: 1 }));
  while (work.length > 0) {
    const { item, depth } = work.pop()!;
    max = Math.max(max, depth);
    for (const child of item.children) work.push({ item: child, depth: depth + 1 });
  }
  return max;
}

const count = (items: PastedItem[]): number =>
  items.reduce((sum, item) => sum + 1 + count(item.children), 0);

describe('deep trees from outside are lifted, never dropped', () => {
  it('a backup with a chain of 100,000 tabs: all kept, none deeper than the bound', () => {
    const { nodes } = normalizeNodes(deepChainNodes(100_000), 'Found', () => 'rescue');
    expect(nodes.filter((node) => node.type === 'tab')).toHaveLength(100_000);
    expect(deepest(nodes)).toBeLessThanOrEqual(MAX_DEPTH);
  });

  it('the import dialog lists and selects the windows of such a file', () => {
    const text = JSON.stringify({
      format: 'tab-bat-backup',
      version: 2,
      createdAt: 1,
      nodes: deepChainNodes(20_000),
    });
    const { backup } = readImportFile(text);
    const windows = listWindows(backup);
    expect(windows.reduce((sum, window) => sum + window.tabs, 0)).toBe(20_000);
    const selected = selectWindows(
      backup,
      windows.map((window) => window.id),
    );
    expect(selected.nodes.filter((node) => node.type === 'tab')).toHaveLength(20_000);
  });

  it('texts longer than the bound are cut, and counted as fixed', () => {
    const long = 'x'.repeat(MAX_TEXT_LENGTH + 10);
    const { nodes, fixed } = normalizeNodes([
      { id: 'root', type: 'root', children: ['w'] },
      { id: 'w', type: 'window', children: ['t'] },
      { id: 't', type: 'tab', url: 'https://a.example/', title: long, children: [] },
    ]);
    const tab = nodes.find((node) => node.id === 't');
    expect(tab?.type === 'tab' && tab.title.length).toBe(MAX_TEXT_LENGTH);
    expect(fixed).toBe(1);
  });

  it('a Tabs Outliner path 50,000 levels deep is read at once, and kept', async () => {
    const data: unknown[] = [{ type: 2000 }, [2001, { type: 'savedwin' }, [0]]];
    const path = [0];
    for (let i = 0; i < 2000; i++) {
      path.push(0);
      data.push([2001, { data: { url: `https://example.com/${i}` } }, [...path]]);
    }
    data.push([2001, { data: { url: 'https://deep.example/' } }, Array(50_000).fill(0)]);
    let result: ReturnType<typeof convertTabsOutliner> | undefined;
    expectInBudget('convert', 2000, await timed(() => (result = convertTabsOutliner(data))));
    const { nodes } = normalizeNodes(result!.backup.nodes);
    expect(nodes.filter((node) => node.type === 'tab')).toHaveLength(2001);
    expect(deepest(nodes)).toBeLessThanOrEqual(MAX_DEPTH);
  });

  it('a Tabs Outliner file with more entries than a backup holds is refused', () => {
    const entry = [2001, { data: { url: 'https://a.example/' } }, [0]];
    const data = [{ type: 2000 }, ...Array<unknown>(MAX_BACKUP_NODES + 1).fill(entry)];
    expect(() => convertTabsOutliner(data)).toThrow();
  });

  it('bookmark folders nested 10,000 deep stay at the bound, their bookmarks kept', () => {
    const depth = 10_000;
    const html =
      '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL>' +
      '<DT><H3>F</H3><DL><DT><A HREF="https://a.example/">A</A>'.repeat(depth) +
      '</DL>'.repeat(depth + 1);
    const { backup } = convertBookmarks(html, 1);
    expect(backup.nodes.filter((node) => node.type === 'tab')).toHaveLength(depth);
  });

  it('a share code nested 100,000 deep: read, lifted to the bound', async () => {
    // `JSON.stringify` cannot write that deep; a code is any text someone made.
    const json = `{"v":1,"items":[${'{"kind":"note","children":['.repeat(100_000)}${'{"kind":"note","text":"x","children":[]}'}${']}'.repeat(100_000)}]}`;
    const code = `TBW1-${toBase64(await gzipText(json))}`;
    const items = (await decodeShareCode(code))!;
    expect(count(items)).toBe(100_001);
    expect(itemDepth(items)).toBeLessThanOrEqual(MAX_DEPTH);
  });

  it('Markdown indented one step more per line: lifted to the bound', () => {
    const lines = Array.from({ length: 5000 }, (_, i) => `${' '.repeat(i)}- note ${i}`);
    const items = parseMarkdown(lines.join('\n'));
    expect(count(items)).toBe(5000);
    expect(itemDepth(items)).toBeLessThanOrEqual(MAX_DEPTH);
  });

  it('pasted items: at most as many as a backup holds, texts cut, unknown kinds left out', () => {
    const many = Array.from({ length: MAX_BACKUP_NODES + 5 }, () => ({
      kind: 'note',
      text: 'n',
      children: [],
    }));
    expect(cleanItems(many)).toHaveLength(MAX_BACKUP_NODES);
    const [note] = cleanItems([{ kind: 'note', text: 'x'.repeat(MAX_TEXT_LENGTH + 1) }]);
    expect(note?.text).toHaveLength(MAX_TEXT_LENGTH);
    expect(cleanItems([{ kind: 'constructor' }, null, 'x', { kind: 'tab' }])).toEqual([]);
    expect(cleanItems('no list')).toEqual([]);
  });
});

describe('patterns over outside HTML take linear time', () => {
  it('a drop of opening links without their end', async () => {
    const html = '<a href="x" '.repeat(5000);
    expectInBudget(
      'links without end',
      500,
      await timed(() => droppedLinks({ uriList: 'https://a.example/', html })),
    );
    const many = `${'<a href="https://a.example/">'.repeat(5000)}A</a>`;
    expectInBudget(
      'many links',
      500,
      await timed(() => droppedLinks({ uriList: 'https://a.example/', html: many })),
    );
  });

  it('a drop still takes the titles of its links', () => {
    const items = droppedLinks({
      uriList: 'https://a.example/\nhttps://b.example/',
      html: '<p><A class="x" href="https://a.example/">The <b>A</b>\n page</a><a href=\'https://b.example/\'>B</A>',
    });
    expect(items.map((item) => item.text)).toEqual(['The A page', 'B']);
  });

  it('the HTML of a drop is read only up to its bound', () => {
    const html = `<a href="https://a.example/">A</a>${' '.repeat(MAX_DROP_HTML_LENGTH)}`;
    expect(droppedLinks({ uriList: 'https://a.example/', html })[0]?.text).toBe(
      'https://a.example/',
    );
  });

  it('20,000 folder headings without their end in a bookmark file', async () => {
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL>${'<DT><H3>'.repeat(20_000)}`;
    expectInBudget('headings', 500, await timed(() => parseBookmarks(html)));
    const links = `<DL>${'<DT><A HREF="x">'.repeat(20_000)}`;
    expectInBudget('links', 500, await timed(() => parseBookmarks(links)));
    const open = `<DL>${'<DT><A '.repeat(20_000)}`;
    expectInBudget('open tags', 500, await timed(() => parseBookmarks(open)));
  });

  it('tags are stripped in one pass, also from a run of "<"', async () => {
    expect(stripTags('a<b>c</b><d')).toBe('ac<d');
    expectInBudget('stripTags', 200, await timed(() => stripTags('<'.repeat(100_000))));
  });

  it('a character reference named like an inherited field stays as it is', () => {
    expect(decodeEntities('&constructor; &amp; &toString;')).toBe('&constructor; & &toString;');
  });
});

describe('a WebDAV listing is read in one pass', () => {
  const folder = 'https://dav.example/tb/';
  const inOne = (body: string) => `<d:multistatus xmlns:d="DAV:">${body}</d:multistatus>`;
  const entry = '<d:response><d:href>/tb/a.json</d:href></d:response>';

  it('100,000 opening tags without a closing one', async () => {
    const cases = {
      'response, no end': inOne('<d:response>'.repeat(100_000)),
      'response, no end of the tag': `<d:multistatus xmlns:d="DAV:">${'<d:response '.repeat(100_000)}`,
      'href, no end': inOne(`<d:response>${'<d:href>'.repeat(100_000)}</d:response>`),
      'href, no end of the tag': inOne(`<d:response>${'<d:href '.repeat(100_000)}</d:response>`),
      'quotes, no end': inOne(`<d:response>${`<d:href x="'`.repeat(100_000)}</d:response>`),
      'etag, no end': inOne(
        `<d:response><d:href>/tb/a</d:href>${'<d:getetag>'.repeat(100_000)}</d:response>`,
      ),
    };
    for (const [name, xml] of Object.entries(cases)) {
      const read = () => expect(() => parseMultistatus(xml, folder)).toThrow('listing-incomplete');
      expectInBudget(name, 500, await timed(read));
    }
  });

  it('with a broken part it is refused, not read up to there', () => {
    const xml = inOne(entry + '<d:response>'.repeat(10));
    expect(() => parseMultistatus(xml, folder)).toThrow('listing-incomplete');
  });
});

describe('files and downloads have a size bound', () => {
  it('a file to import or of settings larger than the bound is not read', async () => {
    let read = false;
    const file = {
      size: MAX_FILE_BYTES + 1,
      text: async () => {
        read = true;
        return '';
      },
    };
    await expect(readPickedFile(file)).rejects.toThrow(/MB/);
    expect(read).toBe(false);
    await expect(readPickedFile({ size: 2, text: async () => '{}' })).resolves.toBe('{}');
  });

  it('a download is read up to the bound and refused beyond', async () => {
    await expect(boundedText(new Response('hello'))).resolves.toBe('hello');
    await expect(boundedText(new Response('hello'), 4)).rejects.toThrow('damaged');
    const declared = new Response('x', {
      headers: { 'Content-Length': `${MAX_DOWNLOAD_BYTES + 1}` },
    });
    await expect(boundedText(declared)).rejects.toThrow('damaged');
    await expect(boundedText(new Response(null))).resolves.toBe('');
  });
});

describe('numbers and names from outside', () => {
  it('pack file names: only pack numbers', () => {
    expect(parsePackName('0000000042.json')).toBe(42);
    expect(parsePackName(`${MAX_PACK_NUMBER}.json`)).toBe(MAX_PACK_NUMBER);
    for (const name of [
      '99999999999999999999.json',
      `${MAX_PACK_NUMBER + 1}.json`,
      '1.5.json',
      '-1.json',
      '.json',
      '1.txt',
    ]) {
      expect(parsePackName(name), name).toBeUndefined();
    }
  });

  /** A place with one list's events folder, as listings and files. */
  function place(folders: Record<string, string[]>): SyncStore {
    const root = 'lists/work/events';
    return {
      list: async (path: string) =>
        path === root
          ? Object.keys(folders).map((name) => ({ name, folder: true }))
          : (folders[path.slice(root.length + 1)] ?? []).map((name) => ({ name, folder: false })),
      get: async (path: string) => `data of ${path}`,
      put: async () => undefined,
      delete: async () => undefined,
      makeFolders: async () => undefined,
      stat: async () => undefined,
      move: async () => undefined,
    };
  }

  it('a pack named with 20 digits and folders that are no device are passed over', async () => {
    const log = new FileLog(
      place({
        dev: ['0000000001.json', '99999999999999999999.json'],
        __proto__x: ['0000000001.json'],
        constructor: ['0000000001.json'],
        '..': ['0000000001.json'],
      }),
    );
    const { packs, cursor } = await log.read(listId('work'), {});
    expect(packs.map((pack) => `${pack.member}/${pack.seq}`).sort()).toEqual([
      '__proto__x/1',
      'dev/1',
    ]);
    expect(Object.hasOwn(cursor, 'constructor')).toBe(false);
    expect(await log.lastSeq(listId('work'), deviceId('dev'))).toBe(1);
  });

  it('the highest of very many pack numbers, without a spread', async () => {
    const names = Array.from({ length: 200_000 }, (_, i) => `${i + 1}.json`);
    const log = new FileLog(place({ dev: names }));
    expect(await log.lastSeq(listId('work'), deviceId('dev'))).toBe(200_000);
  });

  it('a server whose pages do not move on ends the read', async () => {
    let pages = 0;
    const server = {
      events: async () => {
        pages++;
        return { events: [{ pos: 3, member: 'dev', seq: 1, data: 'x' }], last: 1000 };
      },
    } as unknown as ServerEvents;
    const { packs, cursor } = await new ServerLog(server).read(listId('work'), { '@pos': 2 });
    expect(pages).toBeLessThan(5);
    expect(packs.length).toBeLessThan(5);
    expect(cursor['@pos']).toBe(3);
  });

  it('names of a WebDAV listing that leave the folder are passed over', () => {
    const xml = (href: string) =>
      `<d:multistatus xmlns:d="DAV:"><d:response><d:href>${href}</d:href><d:propstat><d:prop><d:resourcetype/></d:prop></d:propstat></d:response></d:multistatus>`;
    const folder = 'https://dav.example/tb/lists/';
    expect(parseMultistatus(xml('/tb/lists/a%2f..'), folder)).toEqual([]);
    expect(parseMultistatus(xml('/tb/lists/a%5cb'), folder)).toEqual([]);
    expect(parseMultistatus(xml('/tb/lists/%E0%A4%A'), folder)).toEqual([]);
    expect(parseMultistatus(xml('/tb/lists/work'), folder).map((entry) => entry.name)).toEqual([
      'work',
    ]);
    expect(isEntryName('a b')).toBe(true);
    expect(isEntryName('0000000001.json')).toBe(true);
    expect(parseMultistatus(xml('/tb/lists/0000000001.json'), folder)).toHaveLength(1);
    for (const name of ['', '.', '..', 'a/b', 'a\\b', 'a\0b'])
      expect(isEntryName(name)).toBe(false);
  });

  it('a settings file or an envelope with a version that is no version', async () => {
    for (const version of [-1e300, 0, 1.5, 2 ** 53]) {
      const settings = JSON.stringify({ format: SETTINGS_FORMAT, version, settings: {} });
      expect(() => parseSettingsFile(settings)).toThrow('not-settings');
      const envelope = JSON.stringify({ format: 'tab-bat-sync', version, data: '' });
      const started = performance.now();
      await expect(decodeEnvelope(envelope)).rejects.toBeInstanceOf(SyncError);
      expectInBudget(`version ${version}`, 500, performance.now() - started);
    }
    const created = parseSettingsFile(
      JSON.stringify({ format: SETTINGS_FORMAT, version: 1, createdAt: 1e300, settings: {} }),
    ).createdAt;
    expect(created).toBe(0);
    expect(() => parseSettingsFile('null')).toThrow('not-settings');
  });
});
