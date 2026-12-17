import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestTree } from '@/lib/tree/test-tree';
import { othersClosedKept } from '@/lib/tree/tree-actions';
import { MAIN_LIST, PRIVATE_LIST, type ListId } from '@/lib/tree/types';
import type { FromViewMessage } from '@/lib/messages';
import type { NodeId } from '@/lib/tree/types';
import {
  handleTreeKey,
  listHeadAt,
  ownsKey,
  ownsPaste,
  routeKey,
  stepStop,
  treeStops,
} from './keyboard';
import type { TreeClient } from './tree-client.svelte';
import { foldsNow } from './tree-search.svelte';
import { filterTree, type FilterResult } from '@/lib/tree/filter';
import type { TreeNode } from '@/lib/tree/types';

/** Whether the keys are read as on a Mac (in the extension a constant of the machine). */
const platform = vi.hoisted(() => ({ mac: false }));
vi.mock('@/lib/platform', async (original) => ({
  ...(await original<typeof import('@/lib/platform')>()),
  get isMac() {
    return platform.mac;
  },
}));

/**
 * w1 (saved): a, b (c below b)
 * w2 (open): d (open)
 */
function sample(more?: (tree: TestTree) => void) {
  const tree = new TestTree();
  tree.window('w1');
  tree.tab('a', 'w1');
  tree.tab('b', 'w1');
  tree.tab('c', 'b');
  tree.window('w2', { chromeWindowId: 1 });
  tree.tab('d', 'w2', { chromeTabId: 1 });
  more?.(tree);
  return tree.nodes;
}

/** A tree view that records what the keys ask of it. */
function stubClient({
  focus,
  selected = [],
  more,
}: { focus?: NodeId; selected?: NodeId[]; more?: (tree: TestTree) => void } = {}) {
  const nodes = sample(more);
  const calls: unknown[][] = [];
  const sent: FromViewMessage[] = [];
  /** The rows a selection was stretched to. */
  const ranges: NodeId[] = [];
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
    filter: undefined as FilterResult | undefined,
    foldsNow: (node: TreeNode) => foldsNow(client.filter, node),
    moveIds: [],
    favoriteResult: true,
    sectionWindows: () => [],
    targetsFor: pick,
    selectedFor: pick,
    select(id: NodeId, how?: { range?: boolean }) {
      if (how?.range) ranges.push(id);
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
    jumpInWindow: record('jumpInWindow'),
    openLastOpen: record('openLastOpen'),
    moveToEdge: record('moveToEdge'),
    // The keys that destroy: what they ask for is recorded, nothing is done.
    saveAndClose: record('saveAndClose'),
    closeOrDelete: record('closeOrDelete'),
    closeOthers: record('closeOthers'),
    closesOthers: (ids: NodeId[]) => othersClosedKept(nodes, ids).close.length > 0,
    delete: record('delete'),
    clearSelection: () => selection.clear(),
    isOpen: (node: { type: string; chromeTabId?: unknown; chromeWindowId?: unknown }) =>
      (node.chromeTabId ?? node.chromeWindowId ?? null) !== null,
    toggleFavorite: (ids: NodeId[]) => {
      calls.push(['toggleFavorite', ids]);
      return client.favoriteResult;
    },
  };
  return { client, calls, sent, nodes, ranges };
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

  it("Alt+Enter opens the tabs last open of the row's window; without a window, nothing", () => {
    const stub = stubClient({ focus: 'c' });
    expect(handle(stub, press('Enter', { altKey: true }))).toBe(true);
    expect(stub.calls).toEqual([['openLastOpen', 'w1']]);
    const none = stubClient();
    expect(handle(none, press('Enter', { altKey: true }))).toBe(false);
    expect(none.calls).toEqual([]);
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

  it('Alt+arrows move windows in the list only, not over the border of the archive nor in it', () => {
    const more = (tree: TestTree) => {
      tree.window('new', { archivedAt: 2 });
      tree.window('old', { archivedAt: 1 });
    };
    const alt = (focus: NodeId, key: string, selected: NodeId[] = []) => {
      const stub = stubClient({ focus, selected, more });
      stub.client.order.push('new', 'old');
      handle(stub, press(key, { altKey: true }));
      return stub.calls;
    };
    expect(alt('w2', 'ArrowUp')).toEqual([['moveMany', ['w2'], 'w1', 'before']]);
    expect(alt('w2', 'ArrowDown')).toEqual([]);
    for (const id of ['new', 'old']) {
      for (const key of ['ArrowUp', 'ArrowDown']) expect(alt(id, key)).toEqual([]);
    }
    // Selected together, only the one in the list moves.
    expect(alt('w2', 'ArrowUp', ['w2', 'old'])).toEqual([['moveMany', ['w2'], 'w1', 'before']]);
    expect(alt('w1', 'ArrowDown', ['w1', 'old'])).toEqual([['moveMany', ['w1'], 'w2', 'after']]);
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

  it('under a state filter alone, the arrows fold and unfold what it shows as it is', () => {
    // w3 (saved, folded): e. The filter shows the saved windows whole, folded as they are.
    const folded = (tree: TestTree) => {
      tree.window('w3', { collapsed: true });
      tree.tab('e', 'w3');
    };
    const right = stubClient({ focus: 'w3', more: folded });
    right.client.order = [...right.client.order, 'w3'];
    right.client.filter = filterTree(right.nodes, '', { state: 'saved' });
    expect(handle(right, press('ArrowRight'))).toBe(true);
    expect(right.sent).toEqual([{ type: 'set-collapsed', nodeId: 'w3', collapsed: false }]);
    const left = stubClient({ focus: 'b' });
    left.client.filter = filterTree(left.nodes, '', { state: 'saved' });
    expect(handle(left, press('ArrowLeft'))).toBe(true);
    expect(left.sent).toEqual([{ type: 'set-collapsed', nodeId: 'b', collapsed: true }]);
  });

  it('what a filter opens to lead to a match, and anything in a search, the arrows only pass', () => {
    // b is folded with the open tab c below it, in the saved window w1.
    const folded = (tree: TestTree) => {
      tree.nodes.set('b', { ...tree.nodes.get('b')!, collapsed: true });
      tree.nodes.set('c', { ...tree.nodes.get('c')!, chromeTabId: 5 } as TreeNode);
    };
    const opened = stubClient({ focus: 'b', more: folded });
    opened.client.filter = filterTree(opened.nodes, '', { state: 'open' });
    expect(opened.client.filter?.opened?.has('b')).toBe(true);
    handle(opened, press('ArrowRight'));
    expect(opened.sent).toEqual([]);
    expect(opened.client.focusId).toBe('c');
    // A search opens everything it shows: neither arrow folds or unfolds.
    const search = stubClient({ focus: 'b', more: folded });
    search.client.filter = filterTree(search.nodes, 'c');
    handle(search, press('ArrowRight'));
    const open = stubClient({ focus: 'w1' });
    open.client.filter = filterTree(open.nodes, 'a');
    handle(open, press('ArrowLeft'));
    expect([...search.sent, ...open.sent]).toEqual([]);
  });
});

describe('the keys that close and delete (not on a Mac)', () => {
  it('Backspace closes open entries and keeps them saved, it never deletes', () => {
    const open = stubClient({ focus: 'd' });
    expect(handle(open, press('Backspace'))).toBe(true);
    expect(open.calls).toEqual([['saveAndClose', ['d']]]);
    // Of a selection only the open ones; the saved ones are left alone.
    const mixed = stubClient({ focus: 'a', selected: ['a', 'd'] });
    expect(handle(mixed, press('Backspace'))).toBe(true);
    expect(mixed.calls).toEqual([['saveAndClose', ['d']]]);
  });

  it('Backspace on a saved entry does nothing at all', () => {
    const saved = stubClient({ focus: 'a' });
    expect(handle(saved, press('Backspace'))).toBe(false);
    expect(saved.calls).toEqual([]);
    expect(saved.client.focusId).toBe('a');
    // Also with Shift: Backspace is never the key that deletes.
    expect(handle(saved, press('Backspace', { shiftKey: true }))).toBe(false);
    expect(saved.calls).toEqual([]);
  });

  it('Shift+Backspace closes the other tabs of the window and keeps them', () => {
    const more = (tree: TestTree) => tree.tab('e', 'w2', { chromeTabId: 2 });
    const stub = stubClient({ focus: 'd', more });
    expect(handle(stub, press('Backspace', { shiftKey: true }))).toBe(true);
    expect(stub.calls).toEqual([['closeOthers', ['d']]]);
    // The selection stays open together.
    const both = stubClient({ focus: 'd', selected: ['d', 'e'], more });
    expect(handle(both, press('Backspace', { shiftKey: true }))).toBe(false);
    expect(both.calls).toEqual([]);
  });

  it('Shift+Backspace with no other tab, or in the private windows: nothing', () => {
    const alone = stubClient({ focus: 'd' });
    expect(handle(alone, press('Backspace', { shiftKey: true }))).toBe(false);
    const secret = stubClient({
      focus: 'd',
      more: (tree) => {
        const window = tree.nodes.get('w2')!;
        tree.nodes.set('w2', { ...window, listId: PRIVATE_LIST } as typeof window);
        tree.tab('e', 'w2', { chromeTabId: 2 });
      },
    });
    expect(handle(secret, press('Backspace', { shiftKey: true }))).toBe(false);
    expect([...alone.calls, ...secret.calls]).toEqual([]);
  });

  it('Delete takes each selected entry and keeps what is below it', () => {
    const stub = stubClient({ focus: 'b' });
    expect(handle(stub, press('Delete'))).toBe(true);
    expect(stub.calls).toEqual([['closeOrDelete', ['b']]]);
    // The focus moves on to the next row that stays.
    expect(stub.client.focusId).toBe('c');
  });

  it('Shift+Delete takes the entries below along', () => {
    const stub = stubClient({ focus: 'b' });
    expect(handle(stub, press('Delete', { shiftKey: true }))).toBe(true);
    expect(stub.calls).toEqual([['delete', ['b'], { withChildren: true }]]);
  });

  it('Delete of the last row puts the focus on the row before', () => {
    const stub = stubClient({ focus: 'd' });
    expect(handle(stub, press('Delete'))).toBe(true);
    expect(stub.calls).toEqual([['closeOrDelete', ['d']]]);
    expect(stub.client.focusId).toBe('w2');
  });

  it('Delete without a focus and without a selection does nothing', () => {
    const stub = stubClient();
    expect(handle(stub, press('Delete'))).toBe(false);
    expect(stub.calls).toEqual([]);
  });
});

describe('the keys on a Mac', () => {
  beforeEach(() => {
    platform.mac = true;
  });
  afterEach(() => {
    platform.mac = false;
  });

  it('⌫ deletes as Delete does elsewhere, and never closes the others', () => {
    const stub = stubClient({ focus: 'b' });
    expect(handle(stub, press('Backspace'))).toBe(true);
    expect(stub.calls).toEqual([['closeOrDelete', ['b']]]);
    const more = (tree: TestTree) => tree.tab('e', 'w2', { chromeTabId: 2 });
    const shifted = stubClient({ focus: 'd', more });
    expect(handle(shifted, press('Backspace', { shiftKey: true }))).toBe(true);
    expect(shifted.calls).toEqual([['delete', ['d'], { withChildren: true }]]);
  });

  it('⌘↑ and ⌘↓ go to the first and last row, with ⇧ selecting the range', () => {
    const stub = stubClient({ focus: 'b', selected: ['b'] });
    expect(handle(stub, press('ArrowDown', { metaKey: true }))).toBe(true);
    expect(stub.client.focusId).toBe('d');
    // ⌘ is held, yet the selection goes along (unlike Ctrl with the arrows elsewhere).
    expect([...stub.client.selection]).toEqual(['d']);
    expect(handle(stub, press('ArrowUp', { metaKey: true }))).toBe(true);
    expect(stub.client.focusId).toBe('w1');
    expect([...stub.client.selection]).toEqual(['w1']);
    expect(handle(stub, press('ArrowDown', { metaKey: true, shiftKey: true }))).toBe(true);
    expect(stub.ranges).toEqual(['d']);
    expect(stub.client.anchorId).toBe('w1');
  });

  it('⌥⌘← and ⌥⌘→ go within the window, with ⇧ the entries move there', () => {
    const stub = stubClient({ focus: 'b' });
    expect(handle(stub, press('ArrowLeft', { metaKey: true, altKey: true }))).toBe(true);
    expect(handle(stub, press('ArrowRight', { metaKey: true, altKey: true }))).toBe(true);
    expect(handle(stub, press('ArrowRight', { metaKey: true, altKey: true, shiftKey: true }))).toBe(
      true,
    );
    expect(stub.calls).toEqual([
      ['jumpInWindow', 'window'],
      ['jumpInWindow', 'last'],
      ['moveToEdge', ['b'], 'end'],
    ]);
    // Home and End are not these keys on a Mac.
    const home = stubClient({ focus: 'b' });
    handle(home, press('Home', { altKey: true }));
    expect(home.calls).toEqual([]);
  });
});

describe('which keys the tree takes', () => {
  /** An element inside the given kinds (`button`, `input`, `[role="menu"]`, …). */
  const inside = (...kinds: string[]) => ({
    closest: (selector: string) =>
      selector.split(', ').some((kind) => kinds.includes(kind)) ? {} : null,
  });
  const row = inside('div');
  const free = { quickListOpen: false, dialogOpen: false, contextMenuOpen: false, moving: false };
  const key = (k: string, mods: { ctrl?: boolean; meta?: boolean; shift?: boolean } = {}) => ({
    key: k,
    ctrlKey: mods.ctrl ?? false,
    metaKey: mods.meta ?? false,
    shiftKey: mods.shift ?? false,
    isComposing: false,
    keyCode: 0,
  });

  it('text fields, dialogs and the context menu keep their keys', () => {
    expect(ownsKey(inside('input'), free)).toBe(true);
    expect(ownsKey(inside('textarea'), free)).toBe(true);
    expect(ownsKey(row, { ...free, dialogOpen: true })).toBe(true);
    expect(ownsKey(row, { ...free, contextMenuOpen: true })).toBe(true);
    expect(ownsKey(row, free)).toBe(false);
    expect(ownsKey(null, free)).toBe(false);
  });

  it('no key reaches the tree under an open dialog, wherever the focus is', () => {
    const dialog = { ...free, dialogOpen: true };
    const keys = [
      key('Delete'),
      key('Enter'),
      key('ArrowDown'),
      key('/'),
      key('?'),
      key('n'),
      key('Escape'),
      key('a', { ctrl: true }),
      key('x', { ctrl: true }),
      key('f', { ctrl: true }),
      key('z', { ctrl: true }),
    ];
    for (const target of [row, null, inside('input'), inside('button')]) {
      for (const pressed of keys) expect(routeKey(pressed, target, dialog)).toBe('none');
    }
    // The same keys do reach it without the dialog.
    expect(keys.map((pressed) => routeKey(pressed, row, free))).not.toContain('none');
  });

  it('a button, choice, link or menu with the focus gets Enter and Tab, not the tree', () => {
    for (const kind of ['button', 'select', 'a', 'summary', '[role="menu"]']) {
      expect(routeKey(key('Enter'), inside(kind), free)).toBe('none');
      expect(routeKey(key('Tab'), inside(kind), free)).toBe('none');
    }
    expect(routeKey(key('Enter'), row, free)).toBe('tree');
    expect(routeKey(key('Delete'), null, free)).toBe('tree');
  });

  it('while entries are on the move, Esc ends it also from a button; Enter stays the button’s', () => {
    const moving = { ...free, moving: true };
    expect(routeKey(key('Escape'), inside('button'), moving)).toBe('tree');
    expect(routeKey(key('Enter'), inside('button'), moving)).toBe('none');
    expect(routeKey(key('Escape'), inside('button'), free)).toBe('none');
    // A text field, the context menu or a dialog keep their Esc.
    expect(routeKey(key('Escape'), inside('input'), moving)).toBe('none');
    expect(routeKey(key('Escape'), row, { ...moving, contextMenuOpen: true })).toBe('none');
    expect(routeKey(key('Escape'), row, { ...moving, dialogOpen: true })).toBe('none');
  });

  it("Ctrl+A on a list's or the archive's head goes to the tree; on other buttons it does not", () => {
    for (const head of ['[data-list-head]', '[data-archive-head]']) {
      expect(routeKey(key('a', { ctrl: true }), inside('button', head), free)).toBe('tree');
      expect(routeKey(key('Enter'), inside('button', head), free)).toBe('none');
    }
    expect(routeKey(key('a', { ctrl: true }), inside('button'), free)).toBe('none');
    expect(routeKey(key('a', { ctrl: true }), inside('input'), free)).toBe('none');
  });

  it('undo and redo also on a button, but not while typing or in a dialog', () => {
    expect(routeKey(key('z', { ctrl: true }), inside('button'), free)).toBe('undo');
    expect(routeKey(key('Z', { meta: true }), row, free)).toBe('undo');
    expect(routeKey(key('y', { ctrl: true }), row, free)).toBe('redo');
    expect(routeKey(key('Z', { ctrl: true, shift: true }), row, free)).toBe('redo');
    expect(routeKey(key('z', { ctrl: true }), inside('input'), free)).toBe('none');
    expect(routeKey(key('y', { ctrl: true }), row, { ...free, dialogOpen: true })).toBe('none');
    // Without Ctrl, z and y are the tree's.
    expect(routeKey(key('z'), row, free)).toBe('tree');
  });

  it('Ctrl+F goes to the search from anywhere, unless the quick list or a dialog is open', () => {
    expect(routeKey(key('f', { ctrl: true }), inside('input'), free)).toBe('search');
    expect(routeKey(key('F', { meta: true }), row, { ...free, contextMenuOpen: true })).toBe(
      'search',
    );
    // The help searches itself; no dialog lets Ctrl+F reach the tree's search behind it.
    expect(routeKey(key('F', { meta: true }), row, { ...free, dialogOpen: true })).toBe('none');
    expect(routeKey(key('f', { ctrl: true }), inside('input'), { ...free, dialogOpen: true })).toBe(
      'none',
    );
    const quickList = { ...free, quickListOpen: true };
    expect(routeKey(key('f', { ctrl: true }), row, quickList)).toBe('none');
    expect(routeKey(key('Enter'), row, quickList)).toBe('none');
  });

  it('a key of an input method composing a word goes nowhere, Ctrl+F included', () => {
    expect(routeKey({ ...key('Enter'), isComposing: true }, row, free)).toBe('none');
    expect(routeKey({ ...key('Escape'), isComposing: true }, null, free)).toBe('none');
    expect(routeKey({ ...key('f', { ctrl: true }), isComposing: true }, row, free)).toBe('none');
    // The key that ends a composition where it is reported after it.
    expect(routeKey({ ...key('Enter'), keyCode: 229 }, row, free)).toBe('none');
    expect(routeKey({ ...key('Enter'), keyCode: 13 }, row, free)).toBe('tree');
  });

  it('Ctrl+V belongs to a text field or a dialog, else to the list', () => {
    expect(ownsPaste(inside('input'), false)).toBe(true);
    expect(ownsPaste(row, true)).toBe(true);
    expect(ownsPaste(row, false)).toBe(false);
    expect(ownsPaste(null, false)).toBe(false);
    // A button with the focus does not keep it: the list pastes below its row.
    expect(ownsPaste(inside('button'), false)).toBe(false);
  });

  it("a list's head names its list, for Ctrl+V while entries are on the move", () => {
    const head = (id: string) => ({
      closest: (selector: string) =>
        selector === '[data-list-head]'
          ? { getAttribute: (name: string) => (name === 'data-list-head' ? id : null) }
          : null,
    });
    expect(listHeadAt(head('work') as never)).toBe('work');
    expect(listHeadAt(head('') as never)).toBeUndefined();
    expect(listHeadAt(row as never)).toBeUndefined();
    expect(listHeadAt(null)).toBeUndefined();
  });
  it("the arrow keys on a list's head go to the tree; other keys and modifiers stay the button's", () => {
    const head = inside('button', '[data-list-head]');
    for (const arrow of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      expect(routeKey(key(arrow), head, free)).toBe('tree');
      expect(routeKey(key(arrow), inside('button'), free)).toBe('none');
    }
    expect(routeKey(key('ArrowDown', { ctrl: true }), head, free)).toBe('none');
    expect(routeKey({ ...key('ArrowDown'), altKey: true }, head, free)).toBe('none');
    expect(routeKey(key(' '), head, free)).toBe('none');
  });
  it("Home and End on a list's head go to the tree, as from a row; on other buttons they do not", () => {
    const head = inside('button', '[data-list-head]');
    for (const edge of ['Home', 'End']) {
      expect(routeKey(key(edge), head, free)).toBe('tree');
      expect(routeKey(key(edge), inside('button'), free)).toBe('none');
      expect(routeKey(key(edge, { ctrl: true }), head, free)).toBe('none');
      // With Shift they would stretch the selection to the far end: not from a head.
      expect(routeKey(key(edge, { shift: true }), head, free)).toBe('none');
    }
    // Shift with the arrows still goes on, as from a row.
    expect(routeKey(key('ArrowDown', { shift: true }), head, free)).toBe('tree');
  });
});

describe("the lists' heads among the rows", () => {
  const WORK = 'work' as ListId;
  const EMPTY = 'empty' as ListId;
  const LAST = 'last' as ListId;

  it('each head before the first row of its list; empty and folded ones in their place', () => {
    const lists: Record<string, ListId | undefined> = { m1: MAIN_LIST, m2: MAIN_LIST, w1: WORK };
    const stops = treeStops(['m1', 'm2', 'w1', 'old'], [MAIN_LIST, EMPTY, WORK, LAST], (id) =>
      // The archive's rows (here "old") belong to no list's part: they come below all heads.
      id === 'old' ? undefined : lists[id],
    );
    expect(stops).toEqual([
      { head: MAIN_LIST },
      { row: 'm1' },
      { row: 'm2' },
      { head: EMPTY },
      { head: WORK },
      { row: 'w1' },
      { head: LAST },
      { row: 'old' },
    ]);
    expect(treeStops([], [MAIN_LIST, WORK], () => MAIN_LIST)).toEqual([
      { head: MAIN_LIST },
      { head: WORK },
    ]);
  });

  it('a step goes to the next stop, held at both ends; from a stop not there, nowhere', () => {
    const stops = treeStops(['m1', 'w1'], [MAIN_LIST, EMPTY, WORK], (id) =>
      id === 'm1' ? MAIN_LIST : WORK,
    );
    expect(stepStop(stops, { row: 'm1' }, 1)).toEqual({ head: EMPTY });
    expect(stepStop(stops, { head: EMPTY }, 1)).toEqual({ head: WORK });
    expect(stepStop(stops, { head: WORK }, -1)).toEqual({ head: EMPTY });
    expect(stepStop(stops, { row: 'm1' }, -1)).toEqual({ head: MAIN_LIST });
    expect(stepStop(stops, { head: MAIN_LIST }, -1)).toEqual({ head: MAIN_LIST });
    expect(stepStop(stops, { row: 'w1' }, 1)).toEqual({ row: 'w1' });
    expect(stepStop(stops, { row: 'gone' }, 1)).toBeUndefined();
  });

  /** w1 and w2 in the main list; Work (empty) and Later (w3) below them. */
  function withHeads(focus?: NodeId) {
    const LATER = 'later' as ListId;
    const stub = stubClient({
      focus,
      more: (tree) => {
        tree.window('w3', { listId: LATER });
        tree.tab('e', 'w3');
      },
    });
    const heads: ListId[] = [];
    const toggled: ListId[] = [];
    Object.assign(stub.client, {
      order: ['w1', 'a', 'b', 'c', 'w2', 'd', 'w3', 'e'],
      showListHeads: true,
      shownLists: [{ id: MAIN_LIST }, { id: WORK }, { id: LATER }],
      collapsedLists: [] as ListId[],
      focusListHead: (id: ListId) => heads.push(id),
      toggleList: (id: ListId) => toggled.push(id),
    });
    return { stub, heads, toggled, LATER };
  }
  /** A key pressed on a list's head. */
  const onHead = (id: ListId, key: string, more: Partial<KeyboardEvent> = {}) =>
    press(key, {
      ...more,
      target: {
        closest: (selector: string) =>
          selector === '[data-list-head]'
            ? { getAttribute: (name: string) => (name === 'data-list-head' ? id : null) }
            : null,
      } as unknown as EventTarget,
    });

  it('from a row, ↓ and ↑ stop on the heads, also of an empty list; Shift goes past them', () => {
    const { stub, heads } = withHeads('d');
    expect(handle(stub, press('ArrowDown'))).toBe(true);
    expect(heads).toEqual([WORK]);
    // The keyboard's row stays: the head only has the browser's focus.
    expect(stub.client.focusId).toBe('d');
    const top = withHeads('w1');
    handle(top.stub, press('ArrowUp'));
    expect(top.heads).toEqual([MAIN_LIST]);
    const shift = withHeads('d');
    handle(shift.stub, press('ArrowDown', { shiftKey: true }));
    expect(shift.heads).toEqual([]);
    expect(shift.stub.client.focusId).toBe('w3');
  });

  it('from a head, ↓ and ↑ go on to the next head or row', () => {
    const { stub, heads, LATER } = withHeads('d');
    expect(handle(stub, onHead(WORK, 'ArrowDown'))).toBe(true);
    expect(heads).toEqual([LATER]);
    handle(stub, onHead(WORK, 'ArrowUp'));
    expect(stub.client.focusId).toBe('d');
    expect([...stub.client.selection]).toEqual(['d']);
    handle(stub, onHead(LATER, 'ArrowDown'));
    expect(stub.client.focusId).toBe('w3');
  });

  it('on a head Home goes to the first stop and End to the last', () => {
    const { stub, heads } = withHeads('d');
    expect(handle(stub, onHead(WORK, 'Home'))).toBe(true);
    expect(heads).toEqual([MAIN_LIST]);
    expect(handle(stub, onHead(WORK, 'End'))).toBe(true);
    expect(stub.client.focusId).toBe('e');
  });

  it('on a head ← folds its list and → unfolds it, or goes on when it is open', () => {
    const { stub, heads, toggled } = withHeads('a');
    handle(stub, onHead(WORK, 'ArrowLeft'));
    expect(toggled).toEqual([WORK]);
    handle(stub, onHead(MAIN_LIST, 'ArrowRight'));
    expect(stub.client.focusId).toBe('w1');
    (stub.client as unknown as { collapsedLists: ListId[] }).collapsedLists = [WORK];
    handle(stub, onHead(WORK, 'ArrowRight'));
    handle(stub, onHead(WORK, 'ArrowLeft'));
    expect(toggled).toEqual([WORK, WORK]);
    expect(heads).toEqual([]);
  });

  it('without heads shown, the arrows go from row to row as before', () => {
    const { stub, heads } = withHeads('d');
    (stub.client as unknown as { showListHeads: boolean }).showListHeads = false;
    handle(stub, press('ArrowDown'));
    expect(heads).toEqual([]);
    expect(stub.client.focusId).toBe('w3');
  });
});
