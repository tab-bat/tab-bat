import { describe, expect, it } from 'vitest';
import { decodeShareCode, encodeShareCode, isShareCode, toItems } from './share-code';
import type { PastedItem } from './markdown';
import { LONG_TEST_MS } from '../test/large';
import { Tree } from './tree';
import { ROOT_ID } from './types';

function sample(): Tree {
  const tree = Tree.empty();
  tree.insert({ id: 's', type: 'separator', text: 'Project', color: 'blue' }, ROOT_ID);
  tree.insert(
    { id: 'w', type: 'window', chromeWindowId: 7, createdAt: 1, name: 'Vacation' },
    ROOT_ID,
  );
  tree.insert({ id: 'g', type: 'group', chromeGroupId: 3, title: 'Hotels', color: 'green' }, 'w');
  const tab = (id: string, extra = {}) => ({
    id,
    type: 'tab' as const,
    chromeTabId: 1,
    url: `https://example.com/${id}`,
    title: id,
    pinned: false,
    active: true,
    ...extra,
  });
  tree.insert(tab('a', { pinned: true, note: 'cheap' }), 'g');
  tree.insert(tab('b'), 'a');
  tree.insert({ id: 'n', type: 'note', text: 'Book by Friday' }, 'w');
  return tree;
}

describe('share code', () => {
  it('gives back the same structure, without anything of the browser', async () => {
    const tree = sample();
    const items = toItems(tree.map, ['s', 'w']);
    const code = await encodeShareCode(items);
    expect(code.startsWith('TBW1-')).toBe(true);
    expect(code).not.toContain('example.com');
    expect(isShareCode(`  ${code}\n`)).toBe(true);
    expect(await decodeShareCode(code)).toEqual(items);
    expect(items[1]).toMatchObject({
      kind: 'window',
      text: 'Vacation',
      children: [
        {
          kind: 'group',
          text: 'Hotels',
          color: 'green',
          children: [{ kind: 'tab', pinned: true, note: 'cheap', children: [{ kind: 'tab' }] }],
        },
        { kind: 'note', text: 'Book by Friday' },
      ],
    });
    expect(JSON.stringify(items)).not.toMatch(/chrome|active/);
  });

  it('refuses damaged codes and what does not belong in one', async () => {
    expect(await decodeShareCode('TBW1-nothing')).toBeUndefined();
    expect(await decodeShareCode('Hello')).toBeUndefined();
    const evil = await encodeShareCode([
      { kind: 'tab', url: 'javascript:alert(1)', text: 'x', children: [] },
      { kind: 'tab', url: 'https://ok.example', text: 'ok', children: [] },
      { kind: 'window', text: 'w', children: [], color: 'black' },
    ] as unknown as PastedItem[]);
    expect(await decodeShareCode(evil)).toEqual([
      { kind: 'tab', url: 'https://ok.example', text: 'ok', children: [] },
      { kind: 'window', text: 'w', children: [] },
    ]);
  });
});

describe('share codes only with addresses Tab-Bat opens by itself', () => {
  it('a hidden javascript: address is left out', async () => {
    const code = await encodeShareCode([
      { kind: 'tab', url: 'java\tscript:alert(1)', text: 'a', children: [] },
      { kind: 'tab', url: 'data:text/html,x', text: 'c', children: [] },
      { kind: 'tab', url: 'https://example.com', text: 'b', children: [] },
    ]);
    const items = await decodeShareCode(code);
    expect(items?.map((item) => item.url)).toEqual(['https://example.com']);
  });

  it('the browser’s own pages stay, also those that open only through the placeholder', async () => {
    const urls = ['chrome://settings', 'chrome://flags', 'about:config'];
    const code = await encodeShareCode(
      urls.map((url) => ({ kind: 'tab' as const, url, text: url, children: [] })),
    );
    expect((await decodeShareCode(code))?.map((item) => item.url)).toEqual(urls);
  });
});

describe('a code that unpacks to far more than it is', () => {
  // Megabytes through the streams of the platform: many seconds on a busy machine.
  it('is taken as damaged', { timeout: LONG_TEST_MS }, async () => {
    const { gzipText, toBase64 } = await import('../sync/format');
    const huge = JSON.stringify({
      v: 1,
      items: [{ kind: 'note', text: 'x'.repeat(30 * 1024 * 1024), children: [] }],
    });
    const packed = await gzipText(huge);
    expect(packed.length).toBeLessThan(200_000);
    const code = (await encodeShareCode([])).slice(0, 5) + toBase64(packed);
    expect(isShareCode(code)).toBe(true);
    expect(await decodeShareCode(code)).toBeUndefined();
  });
});

describe('entries without names, and codes of another shape', () => {
  it('give items without texts, and nothing', async () => {
    const tree = Tree.empty();
    tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 1 }, ROOT_ID);
    tree.insert({ id: 'g', type: 'group', chromeGroupId: null, color: 'grey' }, 'w');
    tree.insert(
      {
        id: 't',
        type: 'tab',
        chromeTabId: null,
        url: 'https://a.example/',
        title: '',
        pinned: false,
        active: false,
      },
      'g',
    );
    tree.insert({ id: 's', type: 'separator' }, 'w');
    expect(toItems(tree.map, [ROOT_ID, 'gone', 'w'])).toEqual([
      {
        kind: 'window',
        children: [
          {
            kind: 'group',
            color: 'grey',
            children: [
              { kind: 'tab', url: 'https://a.example/', text: 'https://a.example/', children: [] },
            ],
          },
          { kind: 'separator', children: [] },
        ],
      },
    ]);
    const { gzipText, toBase64 } = await import('../sync/format');
    for (const data of [{ v: 2, items: [] }, { v: 1, items: {} }, null]) {
      const code = `TBW1-${toBase64(await gzipText(JSON.stringify(data)))}`;
      expect(await decodeShareCode(code), JSON.stringify(data)).toBeUndefined();
    }
  });
});
