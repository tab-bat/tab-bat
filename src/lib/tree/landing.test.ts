import { describe, expect, it } from 'vitest';
import { landingOf, openTabsIn, toFollow, type Landing } from './landing';
import { ROOT_ID, type NodeId, type TreeNode } from './types';

/** Window A (open) with the tab `t` and `u` below it, window B, open or closed. */
function tree({ parent = 'A', open = ['t', 'u'], bOpen = true } = {}) {
  const tab = (id: NodeId, parentId: NodeId, children: NodeId[] = []): TreeNode => ({
    id,
    type: 'tab',
    parentId,
    children,
    chromeTabId: open.includes(id) ? id.charCodeAt(0) : null,
    url: `https://example.com/${id}`,
    title: id,
    pinned: false,
    active: false,
  });
  const window = (id: NodeId, chromeWindowId: number | null): TreeNode => ({
    id,
    type: 'window',
    parentId: ROOT_ID,
    children: parent === id ? ['t'] : [],
    chromeWindowId,
    createdAt: 0,
  });
  const nodes: TreeNode[] = [
    { id: ROOT_ID, type: 'root', parentId: null, children: ['A', 'B'] },
    window('A', 1),
    window('B', bOpen ? 2 : null),
    tab('t', parent, ['u']),
    tab('u', 't'),
  ];
  return new Map(nodes.map((node) => [node.id, node]));
}

const before = { windowId: 'A', open: ['t', 'u'] };
const plain = { refused: false, across: false, keepsClosed: false };

describe('where a moved entry arrived', () => {
  it('its open tabs, with those below it', () => {
    expect(openTabsIn(tree(), 't')).toEqual(['t', 'u']);
    expect(openTabsIn(tree({ open: ['u'] }), 't')).toEqual(['u']);
    expect(openTabsIn(tree(), 'gone')).toEqual([]);
  });

  it('moved: open in another window', () => {
    expect(landingOf(tree({ parent: 'B' }), 't', before, plain)).toEqual({
      id: 't',
      how: 'moved',
      windowId: 'B',
      wereOpen: ['t', 'u'],
      open: ['t', 'u'],
    });
  });

  it('opened again between private and normal windows; there already in its own', () => {
    const map = tree({ parent: 'B' });
    expect(landingOf(map, 't', before, { ...plain, across: true }).how).toBe('reopened');
    expect(landingOf(tree(), 't', before, plain).how).toBe('there');
  });

  it('saved: closed there as the setting says, or nothing was open', () => {
    const map = tree({ parent: 'B', open: [], bOpen: false });
    expect(landingOf(map, 't', before, { ...plain, keepsClosed: true })).toMatchObject({
      how: 'saved',
      open: [],
    });
    expect(landingOf(map, 't', { windowId: 'A', open: [] }, plain).how).toBe('saved');
  });

  it('refused: said by the move, gone, or not open again where it should be', () => {
    const there = tree({ parent: 'B' });
    expect(landingOf(there, 't', before, { ...plain, refused: true }).how).toBe('refused');
    expect(landingOf(there, 'gone', before, plain).how).toBe('refused');
    const shut = tree({ parent: 'B', open: [], bOpen: false });
    expect(landingOf(shut, 't', before, plain).how).toBe('refused');
    // The setting is about closed windows only.
    const inOpen = tree({ parent: 'B', open: [] });
    expect(landingOf(inOpen, 't', before, { ...plain, keepsClosed: true }).how).toBe('refused');
  });
});

describe('the entry to bring to the front', () => {
  const landing = (more: Partial<Landing>): Landing => ({
    id: 't',
    how: 'moved',
    wereOpen: ['t'],
    open: ['t'],
    ...more,
  });

  it('the first, moved, opened again or there already', () => {
    for (const how of ['moved', 'reopened', 'there'] as const) {
      expect(toFollow([landing({ how }), landing({ id: 'u' })])).toBe('t');
    }
  });

  it('none when it was refused or saved, or is not open itself', () => {
    expect(toFollow([landing({ how: 'refused' })])).toBeUndefined();
    expect(toFollow([landing({ how: 'saved', open: [] })])).toBeUndefined();
    expect(toFollow([landing({ open: ['u'] })])).toBeUndefined();
    expect(toFollow([])).toBeUndefined();
  });
});
