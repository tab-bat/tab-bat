import { describe, expect, it } from 'vitest';
import { createBackup, importBackup } from '../backup';
import { canMove, placeBelow } from './rules';
import {
  hiddenBySections,
  newWindowIndex,
  sectionDropIndex,
  sectionLanding,
  sectionMembers,
  sectionOf,
} from './sections';
import { TreeSync, type BrowserWindow } from './sync';
import { Tree } from './tree';
import { filterTree } from './filter';
import { tabsOf } from './labels';
import { visibleOrder } from './selection';
import { ROOT_ID, type NoteNode, type SeparatorNode, type TabNode, type WindowNode } from './types';

function win(id: number, tabIds: number[]): BrowserWindow {
  return {
    id,
    tabs: tabIds.map((tabId) => ({
      id: tabId,
      windowId: id,
      url: `https://example.com/${tabId}`,
      title: `Tab ${tabId}`,
      pinned: false,
      active: false,
    })),
  };
}

let counter = 0;
const newSync = (tree = Tree.empty()) =>
  new TreeSync(tree, { newId: () => `n${++counter}`, now: () => 0 });

const note = (id: string, text = id) => ({ id, type: 'note' as const, text });
const separator = (id: string, text?: string) => ({ id, type: 'separator' as const, text });

/** The top level as labels: W1 for window 1 (S for saved), N:text, ---text. */
function top(sync: TreeSync): string[] {
  return sync.tree.childrenOf(ROOT_ID).map(label);
}

function label(node: ReturnType<Tree['require']>): string {
  if (node.type === 'window') return node.chromeWindowId === null ? 'S' : `W${node.chromeWindowId}`;
  if (node.type === 'note') return `N:${node.text}`;
  if (node.type === 'separator') return `---${node.text ?? ''}`;
  if (node.type === 'tab') return String(node.chromeTabId ?? 'saved');
  return 'root';
}

function childrenOf(sync: TreeSync, id: string): string[] {
  return sync.tree.childrenOf(id).map(label);
}

/** Two open windows: W1 with tabs 10, 11 and W2 with tab 20. */
function twoWindows() {
  const sync = newSync();
  sync.reconcile([win(1, [10, 11]), win(2, [20])]);
  const [w1, w2] = sync.tree.root.children as [string, string];
  const tabId = (chromeId: number) => sync.nodeOfTab(chromeId)!.id;
  return { sync, w1, w2, tabId };
}

describe('notes and separators', () => {
  it('can be inserted on the top level, in windows and below tabs, but not into separators', () => {
    const { sync, w1, tabId } = twoWindows();

    expect(sync.insertNode(separator('s', 'Private'), ROOT_ID, 0)).toBe(true);
    expect(sync.insertNode(note('top'), ROOT_ID)).toBe(true);
    expect(sync.insertNode(note('inWindow'), w1, 0)).toBe(true);
    expect(sync.insertNode(note('belowTab'), tabId(10))).toBe(true);
    expect(sync.insertNode(note('nope'), 's')).toBe(false);
    expect(sync.insertNode(note('top'), w1)).toBe(false);

    expect(top(sync)).toEqual(['---Private', 'W1', 'W2', 'N:top']);
    expect(childrenOf(sync, w1)).toEqual(['N:inWindow', '10', '11']);
    expect(childrenOf(sync, tabId(10))).toEqual(['N:belowTab']);
  });

  it('keeps tabs inside windows and windows on the top level', () => {
    const { sync, w1, w2, tabId } = twoWindows();
    sync.insertNode(note('top'), ROOT_ID);
    sync.insertNode(separator('s'), ROOT_ID);
    sync.insertNode(note('inWindow'), w1);
    const nodes = sync.tree.map;

    // Tabs never leave windows.
    expect(canMove(nodes, tabId(10), 'top', 'after')).toBe(false);
    expect(canMove(nodes, tabId(10), 'top', 'inside')).toBe(false);
    expect(canMove(nodes, tabId(10), 'inWindow', 'inside')).toBe(true);
    expect(canMove(nodes, tabId(10), 'inWindow', 'after')).toBe(true);
    // Windows stay on the top level, next to notes and separators too.
    expect(canMove(nodes, w2, 's', 'before')).toBe(true);
    expect(canMove(nodes, w2, 's', 'inside')).toBe(false);
    expect(canMove(nodes, w2, 'inWindow', 'after')).toBe(false);
    expect(canMove(nodes, w2, w1, 'inside')).toBe(true);
    // Notes and separators go anywhere, but nothing goes into a separator.
    expect(canMove(nodes, 'top', tabId(20), 'inside')).toBe(true);
    expect(canMove(nodes, 'top', tabId(20), 'after')).toBe(true);
    // A section stays on the top level.
    expect(canMove(nodes, 's', tabId(20), 'after')).toBe(false);
    expect(canMove(nodes, 's', w1, 'before')).toBe(true);
    expect(canMove(nodes, 'top', 's', 'inside')).toBe(false);
    // A note holding a tab stays inside a window.
    sync.move(tabId(11), 'inWindow', 'inside');
    expect(canMove(sync.tree.map, 'inWindow', 's', 'after')).toBe(false);
    expect(canMove(sync.tree.map, 'inWindow', w2, 'inside')).toBe(true);
  });

  it('moves a note with the tabs below it and tells the browser about the tabs', () => {
    const { sync, w1, w2, tabId } = twoWindows();
    sync.insertNode(note('heading'), w1);
    sync.move(tabId(11), 'heading', 'inside');

    const result = sync.move('heading', w2, 'inside');

    expect(result).toMatchObject({ kind: 'move-tabs', tabIds: [11], windowId: 2 });
    expect(childrenOf(sync, w2)).toEqual(['20', 'N:heading']);
    expect(sync.move('heading', ROOT_ID, 'after')).toBeUndefined();
  });

  it('moves notes on the top level without the browser', () => {
    const { sync, w2 } = twoWindows();
    sync.insertNode(note('top'), ROOT_ID);

    expect(sync.move('top', w2, 'before')).toEqual({ kind: 'none' });
    expect(top(sync)).toEqual(['W1', 'N:top', 'W2']);
  });

  it('sets texts and colours', () => {
    const { sync, w1 } = twoWindows();
    sync.insertNode(note('n', ''), w1);
    sync.insertNode(separator('s'), ROOT_ID);

    sync.rename('n', '  Price 349 €\ncompare with another shop  \n');
    sync.rename('s', '  Work ');
    sync.setColor('s', 'blue');
    sync.setColor('n', 'red');

    expect((sync.tree.require('n') as NoteNode).text).toBe(
      'Price 349 €\ncompare with another shop',
    );
    expect(sync.tree.require('s')).toMatchObject({ text: 'Work', color: 'blue' });
    expect(sync.tree.require('n')).not.toHaveProperty('color');

    sync.rename('s', ' ');
    expect((sync.tree.require('s') as SeparatorNode).text).toBeUndefined();
  });

  it('keeps a closed window that holds a note, without its open tabs', () => {
    const { sync, w1, tabId } = twoWindows();
    sync.insertNode(note('n'), tabId(10));

    sync.windowRemoved(1);
    sync.finishPendingClosings();

    const window = sync.tree.require(w1) as WindowNode;
    expect(window.archivedAt).toBeUndefined();
    expect(window.chromeWindowId).toBeNull();
    // The note moved up into the place of its closed tab.
    expect(childrenOf(sync, w1)).toEqual(['N:n']);
  });

  it('lifts the children of a deleted note, unless asked to take them along', () => {
    const { sync, w1, tabId } = twoWindows();
    sync.insertNode(note('n'), w1, 0);
    sync.move(tabId(10), 'n', 'inside');

    expect(sync.deleteNode('n')).toEqual({ windowIds: [], tabIds: [], reopen: [] });
    expect(childrenOf(sync, w1)).toEqual(['10', '11']);

    sync.insertNode(note('m'), w1, 0);
    sync.move(tabId(10), 'm', 'inside');
    expect(sync.deleteNode('m', { withChildren: true })).toMatchObject({ tabIds: [10] });
  });

  it('never restores notes or separators', () => {
    const { sync, w1 } = twoWindows();
    sync.insertNode(note('n'), w1);
    sync.saveWindow(w1);

    expect(sync.restorePlan('n')).toBeUndefined();
    const plan = sync.restorePlan(w1);
    expect(plan?.kind === 'window' && plan.tabs.map((t) => t.url)).toEqual([
      'https://example.com/10',
      'https://example.com/11',
    ]);
  });

  it('adds new windows before the first section', () => {
    const { sync } = twoWindows();
    sync.insertNode(separator('s', 'Archive'), ROOT_ID, 1);

    sync.syncWindow(win(3, [30]));

    expect(top(sync)).toEqual(['W1', 'W3', '---Archive', 'W2']);
  });

  it('undoes an insertion', () => {
    const { sync, w1 } = twoWindows();
    sync.tree.takeChanges();
    sync.insertNode(note('n'), w1, 0);

    sync.undo(sync.tree.takeChanges().previous);

    expect(sync.tree.get('n')).toBeUndefined();
    expect(childrenOf(sync, w1)).toEqual(['10', '11']);
  });
});

describe('sections', () => {
  function sectioned() {
    const { sync, w1, w2 } = twoWindows();
    sync.insertNode(separator('a', 'Work'), ROOT_ID, 1);
    sync.syncWindow(win(3, [30]));
    sync.insertNode(separator('b'), ROOT_ID);
    sync.insertNode(note('end'), ROOT_ID);
    // W1, W3, ---Work, W2, ---, N:end
    return { sync, w1, w2 };
  }

  it('hold the top-level entries up to the next separator', () => {
    const { sync, w1, w2 } = sectioned();
    const nodes = sync.tree.map;

    expect(top(sync)).toEqual(['W1', 'W3', '---Work', 'W2', '---', 'N:end']);
    expect(sectionMembers(nodes, 'a')).toEqual([w2]);
    expect(sectionMembers(nodes, 'b')).toEqual(['end']);
    expect(sectionOf(nodes, w2)?.id).toBe('a');
    expect(sectionOf(nodes, w1)).toBeUndefined();
    expect(newWindowIndex(nodes)).toBe(2);
  });

  it('move as a whole and stay whole', () => {
    const { sync, w1, w2 } = sectioned();
    // W1, W3, ---Work, W2, ---, N:end
    expect(sync.move('b', 'a', 'before')).toEqual({ kind: 'none' });
    expect(top(sync)).toEqual(['W1', 'W3', '---', 'N:end', '---Work', 'W2']);

    // Dropped on a member of another section: after that whole section.
    sync.move('a', 'end', 'before');
    expect(top(sync)).toEqual(['W1', 'W3', '---', 'N:end', '---Work', 'W2']);
    sync.move('b', w2, 'before');
    expect(top(sync)).toEqual(['W1', 'W3', '---Work', 'W2', '---', 'N:end']);

    // Dropped on an entry outside any section: the first section.
    sync.move('b', w1, 'after');
    expect(top(sync)).toEqual(['W1', 'W3', '---', 'N:end', '---Work', 'W2']);

    // Rows inside windows count as their window; a drop on itself does nothing.
    expect(sectionDropIndex(sync.tree.map, 'a', sync.nodeOfTab(10)!.id, 'before')).toBe(2);
    expect(sync.move('a', sync.nodeOfTab(10)!.id, 'before')).toBeUndefined();
    expect(sync.move('a', w2, 'after')).toBeUndefined();
  });

  it('show where a dragged section lands', () => {
    const { sync, w1, w2 } = sectioned();
    // W1, W3, ---Work, W2, ---, N:end
    const nodes = sync.tree.map;
    // Over a row outside sections: before the first section, which is where it already is.
    expect(sectionLanding(nodes, 'a', w1, 'after')).toBeUndefined();
    // Over the other section's heading: before it (no change) or after its last entry.
    expect(sectionLanding(nodes, 'a', 'b', 'before')).toBeUndefined();
    expect(sectionLanding(nodes, 'a', 'b', 'after')).toEqual({ id: 'end', position: 'after' });
    // Section b over W2 (in section a): before b itself would be no change...
    expect(sectionLanding(nodes, 'b', w2, 'after')).toBeUndefined();
    // ...over W1: before section a.
    expect(sectionLanding(nodes, 'b', w1, 'before')).toEqual({ id: 'a', position: 'before' });
  });

  it('let their heading move alone, also into a window and back', () => {
    const { sync, w1, w2 } = sectioned();
    // W1, W3, ---Work, W2, ---, N:end
    expect(canMove(sync.tree.map, 'a', sync.nodeOfTab(10)!.id, 'after')).toBe(false);
    expect(canMove(sync.tree.map, 'a', sync.nodeOfTab(10)!.id, 'after', { alone: true })).toBe(
      true,
    );

    // Only the border shifts: W3 now belongs to the section.
    sync.move('a', sync.tree.root.children[1]!, 'before', { alone: true });
    expect(top(sync)).toEqual(['W1', '---Work', 'W3', 'W2', '---', 'N:end']);

    // Into the window below as its first entry: the section ends.
    sync.move('a', sync.tree.require(w2).children[0]!, 'before', { alone: true });
    expect(top(sync)).toEqual(['W1', 'W3', 'W2', '---', 'N:end']);
    expect(childrenOf(sync, w2)[0]).toBe('---Work');

    // And back out before the window.
    sync.move('a', w2, 'before', { alone: true });
    expect(top(sync)).toEqual(['W1', 'W3', '---Work', 'W2', '---', 'N:end']);
    expect(sync.tree.require(w1).parentId).toBe(ROOT_ID);
  });

  it('leave archived windows out', () => {
    const { sync, w2 } = sectioned();
    sync.windowRemoved(2);
    sync.finishPendingClosings();

    expect((sync.tree.require(w2) as WindowNode).archivedAt).toBeDefined();
    expect(sectionMembers(sync.tree.map, 'a')).toEqual([]);
  });

  it('hide their entries while collapsed, except while searching', () => {
    const { sync, w2 } = sectioned();
    sync.setCollapsed('a', true);
    const nodes = sync.tree.map;

    expect([...hiddenBySections(nodes)]).toEqual([w2]);
    const order = visibleOrder(nodes, { archiveOpen: false });
    expect(order).toContain('a');
    expect(order).not.toContain(w2);
    expect(order).not.toContain(sync.nodeOfTab(20)!.id);

    const search = filterTree(nodes, 'example.com/20');
    expect(visibleOrder(nodes, { archiveOpen: false, visible: search!.visible })).toContain(w2);
  });
});

describe('search, labels and backups with notes', () => {
  it('finds note texts and shows matches with their section', () => {
    const { sync, w1, w2, tabId } = twoWindows();
    sync.insertNode(note('n', 'Rental car still open'), w1);
    sync.insertNode(separator('s', 'Vacation'), ROOT_ID, 1);

    const byNote = filterTree(sync.tree.map, 'rental')!;
    expect(byNote.tabCount).toBe(1);
    expect([...byNote.visible].sort()).toEqual([w1, 'n'].sort());

    const byTab = filterTree(sync.tree.map, 'example.com/20')!;
    expect([...byTab.visible].sort()).toEqual(['s', w2, tabId(20)].sort());

    const bySection = filterTree(sync.tree.map, 'vacation')!;
    expect(bySection.visible.has('s')).toBe(true);
    expect(bySection.visible.has(w2)).toBe(true);
  });

  it('counts tabs below notes as tabs of the window', () => {
    const { sync, w1, tabId } = twoWindows();
    sync.insertNode(note('n'), w1, 0);
    sync.move(tabId(11), 'n', 'inside');

    // The note comes first, with tab 11 below it.
    expect(tabsOf(sync.tree.map, w1).map((t: TabNode) => t.chromeTabId)).toEqual([11, 10]);
  });

  it('exports and imports notes and separators', () => {
    const { sync, w1 } = twoWindows();
    sync.insertNode(note('n', 'Note'), w1);
    sync.insertNode(separator('s', 'Section'), ROOT_ID, 0);
    sync.setColor('s', 'green');
    sync.insertNode(note('top', 'top'), ROOT_ID);

    const target = newSync();
    let id = 0;
    importBackup(target.tree, createBackup(sync.tree.all()), () => `i${++id}`);

    expect(top(target)).toEqual(['---Section', 'S', 'S', 'N:top']);
    expect(target.tree.childrenOf(ROOT_ID)[0]).toMatchObject({ color: 'green' });
    const firstWindow = target.tree.childrenOf(ROOT_ID)[1]!.id;
    expect(childrenOf(target, firstWindow)).toEqual(['saved', 'saved', 'N:Note']);
  });
});

describe('import into a tree with sections', () => {
  it('puts plain windows before the first section and sections at the end', () => {
    const source = newSync();
    source.reconcile([win(1, [10]), win(2, [20])]);
    source.insertNode(separator('s', 'New'), ROOT_ID, 1);

    const target = newSync();
    target.reconcile([win(5, [50])]);
    target.insertNode(separator('t', 'Old'), ROOT_ID);
    target.insertNode(note('old', 'old'), ROOT_ID);
    let id = 0;
    importBackup(target.tree, createBackup(source.tree.all()), () => `i${++id}`);

    expect(top(target)).toEqual(['W5', 'S', '---Old', 'N:old', '---New', 'S']);
  });
});

describe('placeBelow', () => {
  it('puts new rows directly below the row', () => {
    const { sync, w1, tabId } = twoWindows();
    const nodes = sync.tree.map;

    expect(placeBelow(nodes, w1)).toEqual({ parentId: w1, index: 0 });
    expect(placeBelow(nodes, tabId(10))).toEqual({ parentId: w1, index: 1 });
    expect(placeBelow(nodes, undefined)).toEqual({ parentId: ROOT_ID, index: 0 });
    sync.setCollapsed(w1, true);
    expect(placeBelow(sync.tree.map, w1)).toEqual({ parentId: ROOT_ID, index: 1 });
  });
});
