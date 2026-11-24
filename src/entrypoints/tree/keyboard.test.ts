import { describe, expect, it } from 'vitest';
import { TestTree } from '@/lib/tree/test-tree';
import type { FromViewMessage } from '@/lib/messages';
import type { NodeId } from '@/lib/tree/types';
import { handleTreeKey } from './keyboard';
import type { TreeClient } from './tree-client.svelte';

/**
 * w1 (saved): a, b (c below b)
 * w2 (open): d (open)
 */
function sample() {
  const tree = new TestTree();
  tree.window('w1');
  tree.tab('a', 'w1');
  tree.tab('b', 'w1');
  tree.tab('c', 'b');
  tree.window('w2', { chromeWindowId: 1 });
  tree.tab('d', 'w2', { chromeTabId: 1 });
  return tree.nodes;
}

/** A tree view that records what the keys ask of it. */
function stubClient({ focus, selected = [] }: { focus?: NodeId; selected?: NodeId[] } = {}) {
  const nodes = sample();
  const calls: unknown[][] = [];
  const sent: FromViewMessage[] = [];
  const record =
    (name: string, result?: unknown) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      return result;
    };
  const selection = new Set(selected);
  const pick = (id: NodeId) => (selection.has(id) && selection.size > 1 ? [...selection] : [id]);
  const client = {
    nodes,
    order: ['w1', 'a', 'b', 'c', 'w2', 'd'],
    focusId: focus,
    anchorId: undefined as NodeId | undefined,
    selection,
    showFocus: true,
    filter: undefined,
    moveIds: [],
    favoriteResult: true,
    sectionWindows: () => [],
    targetsFor: pick,
    selectedFor: pick,
    select(id: NodeId) {
      selection.clear();
      selection.add(id);
    },
    focusRow(id: NodeId) {
      client.focusId = id;
    },
    send: (message: FromViewMessage) => sent.push(message),
    open: record('open'),
    openMany: record('openMany'),
    moveMany: record('moveMany'),
    toggleFavorite: (ids: NodeId[]) => {
      calls.push(['toggleFavorite', ids]);
      return client.favoriteResult;
    },
  };
  return { client, calls, sent, nodes };
}

const press = (key: string, more: Partial<KeyboardEvent> = {}) =>
  ({
    key,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...more,
  }) as KeyboardEvent;

const context = { openHelp: () => undefined, focusSearch: () => undefined };
const handle = (stub: ReturnType<typeof stubClient>, event: KeyboardEvent) =>
  handleTreeKey(stub.client as unknown as TreeClient, event, context);

describe('handleTreeKey', () => {
  it('Enter opens the focused row, or the selected ones', () => {
    const one = stubClient({ focus: 'a' });
    expect(handle(one, press('Enter'))).toBe(true);
    expect(one.calls).toEqual([['open', 'a']]);
    const many = stubClient({ focus: 'a', selected: ['a', 'd'] });
    expect(handle(many, press('Enter'))).toBe(true);
    expect(many.calls).toEqual([['openMany', ['a', 'd']]]);
  });

  it('Tab puts a row into the one above it, if it can go there', () => {
    const stub = stubClient({ focus: 'b' });
    expect(handle(stub, press('Tab'))).toBe(true);
    expect(stub.calls).toEqual([['moveMany', ['b'], 'a', 'inside']]);
  });

  it('Tab leaves the tree when nothing can move', () => {
    // The first tab of a window has no row above it in the window.
    const first = stubClient({ focus: 'a' });
    expect(handle(first, press('Tab'))).toBe(false);
    expect(first.calls).toEqual([]);
    // A window never goes into another one this way.
    const window = stubClient({ focus: 'w2' });
    expect(handle(window, press('Tab'))).toBe(false);
    expect(window.calls).toEqual([]);
  });

  it('Shift+Tab takes a row out of its parent, but never out of a window', () => {
    const nested = stubClient({ focus: 'c' });
    expect(handle(nested, press('Tab', { shiftKey: true }))).toBe(true);
    expect(nested.calls).toEqual([['moveMany', ['c'], 'b', 'after']]);
    const top = stubClient({ focus: 'a' });
    expect(handle(top, press('Tab', { shiftKey: true }))).toBe(false);
  });

  it('F marks favourites, and is not used when nothing can be one', () => {
    const stub = stubClient({ focus: 'w1' });
    expect(handle(stub, press('f'))).toBe(true);
    expect(stub.calls).toEqual([['toggleFavorite', ['w1']]]);
    stub.client.favoriteResult = false;
    expect(handle(stub, press('F'))).toBe(false);
  });

  it('the arrows move the focus and the selection with it', () => {
    const stub = stubClient({ focus: 'a' });
    expect(handle(stub, press('ArrowDown'))).toBe(true);
    expect(stub.client.focusId).toBe('b');
    expect([...stub.client.selection]).toEqual(['b']);
    handle(stub, press('ArrowUp'));
    handle(stub, press('ArrowUp'));
    expect(stub.client.focusId).toBe('w1');
    // At the top it stays there.
    handle(stub, press('ArrowUp'));
    expect(stub.client.focusId).toBe('w1');
  });

  it('without a focus, the arrows start at the first or last row', () => {
    const down = stubClient();
    handle(down, press('ArrowDown'));
    expect(down.client.focusId).toBe('w1');
    const up = stubClient();
    handle(up, press('ArrowUp'));
    expect(up.client.focusId).toBe('d');
  });

  it('the left arrow folds an open branch, then goes to the parent', () => {
    const stub = stubClient({ focus: 'b' });
    expect(handle(stub, press('ArrowLeft'))).toBe(true);
    expect(stub.sent).toEqual([{ type: 'set-collapsed', nodeId: 'b', collapsed: true }]);
    const leaf = stubClient({ focus: 'c' });
    handle(leaf, press('ArrowLeft'));
    expect(leaf.client.focusId).toBe('b');
  });
});
