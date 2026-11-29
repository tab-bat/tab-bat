import { describe, expect, it } from 'vitest';
import { parseMarkdown, toMarkdown } from './markdown';
import { TreeSync } from './sync';
import { Tree } from './tree';
import { ROOT_ID, type TreeNode } from './types';

let counter = 0;
const newSync = () => new TreeSync(Tree.empty(), { newId: () => `n${++counter}`, now: () => 0 });

/** A tree: section "Work", window "Vacation" (a with child b, note, separator), unnamed window (c). */
function sample() {
  const sync = newSync();
  sync.insertNode({ id: 's', type: 'separator', text: 'Work' }, ROOT_ID);
  sync.paste(
    [
      {
        kind: 'window',
        text: 'Vacation',
        children: [
          {
            kind: 'tab',
            text: 'A [square]',
            url: 'https://a.example/x(1)',
            children: [{ kind: 'tab', text: 'B', url: 'https://b.example', children: [] }],
          },
          { kind: 'note', text: 'Rental car\nstill open', children: [] },
          { kind: 'separator', text: 'Later', children: [] },
        ],
      },
      {
        kind: 'window',
        children: [{ kind: 'tab', text: 'C', url: 'https://c.example', children: [] }],
      },
    ],
    's',
  );
  return sync;
}

/** The tree as nested labels. */
function shape(sync: TreeSync, id = ROOT_ID): unknown[] {
  return sync.tree.childrenOf(id).map((node: TreeNode) => {
    const label =
      node.type === 'window'
        ? `W:${node.name ?? ''}`
        : node.type === 'tab'
          ? `${node.title}<${node.url}>`
          : node.type === 'note'
            ? `N:${node.text}`
            : node.type === 'separator'
              ? `---${node.text ?? ''}`
              : node.type === 'group'
                ? `G:${node.title ?? ''}`
                : node.type;
    return node.children.length > 0 ? [label, shape(sync, node.id)] : label;
  });
}

describe('copying as Markdown', () => {
  it('writes sections, windows, nested tabs, notes and separators', () => {
    const sync = sample();
    const markdown = toMarkdown(sync.tree.map, sync.tree.root.children);

    expect(markdown).toBe(
      [
        '# Work',
        '',
        '## Vacation',
        '- [A \\[square\\]](https://a.example/x%281%29)',
        '  - [B](https://b.example)',
        '- Rental car',
        '  still open',
        '- --- Later',
        '',
        '## *C*',
        '- [C](https://c.example)',
        '',
      ].join('\n'),
    );
  });

  it('reads its own Markdown back into the same tree', () => {
    const sync = sample();
    const markdown = toMarkdown(sync.tree.map, sync.tree.root.children);

    const copy = newSync();
    copy.paste(parseMarkdown(markdown), undefined);

    expect(shape(copy)).toEqual(shape(sync));
  });
});

describe('notes on tabs', () => {
  it('writes a note after the link and reads it back', () => {
    const sync = newSync();
    sync.paste(
      [
        {
          kind: 'window',
          text: 'W',
          children: [
            {
              kind: 'tab',
              text: 'A',
              url: 'https://a.example',
              note: 'Rick & Morty',
              children: [],
            },
          ],
        },
      ],
      undefined,
    );
    const ids = sync.tree.childrenOf(ROOT_ID).map((n) => n.id);
    const markdown = toMarkdown(sync.tree.map, ids);
    expect(markdown).toContain('- [A](https://a.example) — Rick & Morty');
    expect(parseMarkdown(markdown)[0]?.children[0]).toMatchObject({ note: 'Rick & Morty' });
  });
});

describe('pasting', () => {
  it('reads a plain list of addresses and Markdown links from elsewhere', () => {
    expect(parseMarkdown('https://a.example\nhttps://b.example\n')).toMatchObject([
      { kind: 'tab', url: 'https://a.example' },
      { kind: 'tab', url: 'https://b.example' },
    ]);
    expect(
      parseMarkdown('* [A link](https://x.example) with text\n1. <https://y.example>'),
    ).toMatchObject([
      { kind: 'tab', text: 'A link', url: 'https://x.example' },
      { kind: 'tab', url: 'https://y.example' },
    ]);
  });

  it('puts tabs below the current row of a window', () => {
    const sync = sample();
    const vacation = sync.tree.root.children[1]!;
    const a = sync.tree.childrenOf(vacation)[0]!.id;
    const b = sync.tree.childrenOf(a)[0]!.id;

    sync.paste(parseMarkdown('- [New](https://new.example)'), b);

    expect(shape(sync)[1]).toEqual([
      'W:Vacation',
      [
        [
          'A [square]<https://a.example/x(1)>',
          ['B<https://b.example>', 'New<https://new.example>'],
        ],
        'N:Rental car\nstill open',
        '---Later',
      ],
    ]);
  });

  it('gives tabs pasted on the top level a new window after the current entry', () => {
    const sync = sample();

    expect(sync.paste(parseMarkdown('https://x.example\nhttps://y.example'), 's')).toBe(3);

    expect(shape(sync)[1]).toEqual([
      'W:',
      ['https://x.example<https://x.example>', 'https://y.example<https://y.example>'],
    ]);
  });

  it('puts windows after the window of the current row, and notes on the top level', () => {
    const sync = sample();
    const vacation = sync.tree.root.children[1]!;
    const tab = sync.tree.childrenOf(vacation)[0]!.id;

    sync.paste(parseMarkdown('## New\n- [N](https://n.example)\n\n> A paragraph'), tab);

    expect(shape(sync).slice(1, 4)).toEqual([
      expect.arrayContaining(['W:Vacation']),
      ['W:New', ['N<https://n.example>']],
      'N:A paragraph',
    ]);
  });

  it('can be undone in one step', () => {
    const sync = sample();
    const before = shape(sync);
    sync.tree.takeChanges();

    sync.paste(parseMarkdown('## X\n- [x](https://x.example)'), undefined);
    sync.undo(sync.tree.takeChanges().previous);

    expect(shape(sync)).toEqual(before);
  });
});
