import { describe, expect, it } from 'vitest';
import { listId } from './tree/test-tree';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TreeNode,
} from './tree/types';
import {
  anyPrivateWindow,
  areaInUse,
  areaOfEntries,
  nextUndoPlace,
  UNDO_PLACE_AT_START,
  type UndoPlaceEvent,
} from './undo-area';

/** Where undo stands after these events. */
const after = (...events: [UndoPlaceEvent['type'], UndoPlaceEvent['area']][]) =>
  events.reduce((place, [type, area]) => nextUndoPlace(place, { type, area }), UNDO_PLACE_AT_START);
const used = (...events: Parameters<typeof after>) => areaInUse(after(...events), true);

describe('the history in use', () => {
  it('starts with the normal one and goes by what the user chose last', () => {
    expect(used()).toBe('normal');
    expect(used(['chose', 'private'])).toBe('private');
    expect(used(['chose', 'private'], ['chose', 'normal'])).toBe('normal');
  });

  it('right after an action is the one that has it, also when it is not where the user is', () => {
    // A tab moved out of a private window: a normal step, though the private window is chosen.
    expect(used(['chose', 'private'], ['acted', 'normal'])).toBe('normal');
    expect(used(['chose', 'normal'], ['acted', 'private'])).toBe('private');
    // Several in a row: the latest.
    expect(used(['acted', 'private'], ['acted', 'normal'])).toBe('normal');
  });

  it('until the user chooses something else', () => {
    expect(used(['chose', 'private'], ['acted', 'normal'], ['chose', 'private'])).toBe('private');
  });

  it('following the active tab does not take the latest action away, but counts after it', () => {
    expect(used(['acted', 'private'], ['followed', 'normal'])).toBe('private');
    expect(used(['followed', 'private'])).toBe('private');
  });

  it('without anything private there is only the normal one', () => {
    for (const type of ['chose', 'followed', 'acted'] as const) {
      expect(areaInUse(after([type, 'private']), false)).toBe('normal');
    }
  });
});

describe('where entries are', () => {
  const node = (id: NodeId, type: 'window' | 'tab' | 'note', parentId: NodeId, list?: ListId) =>
    ({ id, type, parentId, children: [], ...(list ? { listId: list } : {}) }) as never as TreeNode;
  const nodes = new Map<NodeId, TreeNode>(
    [
      { ...node(ROOT_ID, 'note', ''), type: 'root', children: ['n', 'v', 'p'] } as TreeNode,
      node('n', 'window', ROOT_ID, MAIN_LIST),
      node('nt', 'tab', 'n'),
      node('v', 'window', ROOT_ID, listId('vault')),
      node('p', 'window', ROOT_ID, PRIVATE_LIST),
      node('pt', 'tab', 'p'),
      node('below', 'note', 'pt'),
    ].map((one) => [one.id, one]),
  );

  it('private only when all of them are in the private windows', () => {
    expect(areaOfEntries(nodes, ['pt'])).toBe('private');
    expect(areaOfEntries(nodes, ['p', 'pt', 'below'])).toBe('private');
    expect(areaOfEntries(nodes, ['pt', 'nt'])).toBe('normal');
    expect(areaOfEntries(nodes, ['nt'])).toBe('normal');
  });

  it('a private list is no private window; nothing chosen, or gone, is normal', () => {
    expect(areaOfEntries(nodes, ['v'])).toBe('normal');
    expect(areaOfEntries(nodes, [])).toBe('normal');
    expect(areaOfEntries(nodes, ['gone'])).toBe('normal');
    expect(areaOfEntries(nodes, ['gone', 'pt'])).toBe('private');
  });

  it('tells whether a private window is there', () => {
    expect(anyPrivateWindow(nodes)).toBe(true);
    const top = { ...nodes.get(ROOT_ID)!, children: ['n', 'v'] } as TreeNode;
    expect(anyPrivateWindow(new Map([...nodes, [ROOT_ID, top]]))).toBe(false);
    expect(anyPrivateWindow(new Map())).toBe(false);
  });
});
