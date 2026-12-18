/**
 * A row of the tree, rendered with a real `TreeClient` behind a fake connection to the
 * background: naming a window and editing a note, as the keyboard does it. Rows are drawn as
 * the view draws them, by the virtual list (a small tree: every row).
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { FromViewMessage } from '@/lib/messages';
import { TestTree } from '@/lib/tree/test-tree';
import { ghostPrint } from '@/lib/tree/ghost';
import { PRIVATE_LIST, type TabNode, type TreeNode } from '@/lib/tree/types';
import { connectedView } from '@/test/view';
import type { TreeClient } from './tree-client.svelte';
import VirtualTree from './VirtualTree.svelte';

/** Which browser the rows are drawn for (a build-time constant in the extension). */
const platform = vi.hoisted(() => ({ firefox: false }));
vi.mock('@/lib/platform', async (original) => ({
  ...(await original<typeof import('@/lib/platform')>()),
  get isFirefox() {
    return platform.firefox;
  },
}));

/** How often an icon's tone was asked for: only for rows that are still there. */
const toneAsked = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/lib/favicon', async (original) => {
  const real = await original<typeof import('@/lib/favicon')>();
  return {
    ...real,
    faviconTone: (image: HTMLImageElement) => {
      toneAsked.count++;
      return real.faviconTone(image);
    },
  };
});

/** A view of a window with a tab and a note; what it sent to the background. */
function view() {
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1, name: 'Old name' });
  tree.tab('a', 'w', { chromeTabId: 10, title: 'Example' });
  tree.note('n', 'w', { text: 'A note' });
  return connectedView(tree.nodes);
}

/** The rows of these top-level entries and everything shown inside them. */
function draw(client: TreeClient, ...ids: string[]) {
  const list = document.createElement('ul');
  document.body.append(list);
  return render(VirtualTree, {
    target: list,
    props: { client, list, groups: [{ ids }], shown: () => true },
  });
}

const renames = (sent: FromViewMessage[]) => sent.filter((m) => m.type === 'rename');

describe('renaming in a row', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  it('the rename button opens the name, Enter sends the new one', async () => {
    const { client, sent } = view();
    draw(client, 'w');
    await fireEvent.click(screen.getByRole('button', { name: 'Name window' }));
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Window name' });
    expect(input.value).toBe('Old name');
    expect(document.activeElement).toBe(input);
    await fireEvent.input(input, { target: { value: 'Work' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(renames(sent)).toEqual([{ type: 'rename', nodeId: 'w', name: 'Work' }]);
    expect(client.renamingId).toBeUndefined();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('Escape keeps the old name and sends nothing', async () => {
    const { client, sent } = view();
    draw(client, 'w');
    client.startRename('w');
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Window name' });
    await fireEvent.input(input, { target: { value: 'Typo' } });
    await fireEvent.keyDown(input, { key: 'Escape' });
    expect(renames(sent)).toEqual([]);
    expect(client.renamingId).toBeUndefined();
  });

  it('Enter and Escape of an input method composing the name leave the field open', async () => {
    const { client, sent } = view();
    draw(client, 'w');
    client.startRename('w');
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Window name' });
    await fireEvent.input(input, { target: { value: 'しごと' } });
    // Enter picks the candidate, Escape drops it: neither ends the rename.
    await fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    await fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    // Where the key is reported after the composition's end, only its code marks it.
    await fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(renames(sent)).toEqual([]);
    expect(client.renamingId).toBe('w');
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(renames(sent)).toEqual([{ type: 'rename', nodeId: 'w', name: 'しごと' }]);
  });

  it('a note: Ctrl+Enter and Escape of an input method neither save nor drop it', async () => {
    const { client, sent } = view();
    draw(client, 'w');
    client.startRename('n');
    const area = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Note' });
    await fireEvent.input(area, { target: { value: 'メモ' } });
    await fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true, isComposing: true });
    await fireEvent.keyDown(area, { key: 'Escape', isComposing: true });
    expect(renames(sent)).toEqual([]);
    expect(client.renamingId).toBe('n');
  });

  it('leaving the field saves what was typed', async () => {
    const { client, sent } = view();
    draw(client, 'w');
    client.startRename('w');
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Window name' });
    await fireEvent.input(input, { target: { value: 'Kept' } });
    await fireEvent.blur(input);
    expect(renames(sent)).toEqual([{ type: 'rename', nodeId: 'w', name: 'Kept' }]);
  });

  it('a note takes Enter as a new line and saves with Ctrl+Enter', async () => {
    const { client, sent } = view();
    draw(client, 'w');
    await fireEvent.click(screen.getByRole('button', { name: 'Edit note' }));
    const area = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Note' });
    await fireEvent.input(area, { target: { value: 'Line one\nLine two' } });
    await fireEvent.keyDown(area, { key: 'Enter' });
    expect(renames(sent)).toEqual([]);
    await fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true });
    expect(renames(sent)).toEqual([{ type: 'rename', nodeId: 'n', name: 'Line one\nLine two' }]);
  });

  it('a note emptied and saved is deleted, not kept empty', async () => {
    const { client, sent } = view();
    draw(client, 'w');
    client.startRename('n');
    const area = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Note' });
    await fireEvent.input(area, { target: { value: '  ' } });
    await fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true });
    expect(sent.filter((m) => m.type === 'delete')).toEqual([{ type: 'delete', nodeId: 'n' }]);
    expect(renames(sent)).toEqual([]);
  });
});

describe('the arrow of a window row', () => {
  beforeEach(() => fakeBrowser.reset());

  it('names the window, by its name or else by what the row shows', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, name: 'Work' });
    tree.tab('a', 'w', { chromeTabId: 10, title: 'Example' });
    tree.window('v', { chromeWindowId: 2, collapsed: true });
    tree.tab('b', 'v', { chromeTabId: 20, title: 'Mail' });
    const { client } = connectedView(tree.nodes);
    draw(client, 'w', 'v');
    expect(screen.getByRole('button', { name: 'Collapse window “Work”' })).toBeTruthy();
    const unnamed = screen.getByRole('button', { name: /^Expand window “.+”$/ });
    expect(unnamed.getAttribute('aria-label')).not.toBe('Expand window “”');
  });
});

describe('the container mark of a tab', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => (platform.firefox = false));

  function containers() {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, name: 'Work' });
    tree.tab('a', 'w', { chromeTabId: 10, title: 'Bank', container: 'firefox-container-2' });
    tree.tab('b', 'w', { chromeTabId: 11, title: 'News' });
    tree.window('s', { name: 'Saved' });
    tree.tab('c', 's', { title: 'Mail', container: 'firefox-container-3' });
    const { client } = connectedView(tree.nodes);
    draw(client, 'w', 's');
  }
  const marks = (id: string) =>
    [...document.querySelectorAll(`.row[data-id="${id}"] [role="img"]`)]
      .map((mark) => mark.getAttribute('aria-label'))
      .filter((label) => label === 'In a Firefox container');

  it('Firefox: shown for a tab in a container, open or saved, read out and as a tooltip', () => {
    platform.firefox = true;
    containers();
    expect(marks('a')).toHaveLength(1);
    expect(marks('c')).toHaveLength(1);
    expect(marks('b')).toEqual([]);
    const mark = screen.getAllByRole('img', { name: 'In a Firefox container' })[0]!;
    expect(mark.getAttribute('title')).toBe('In a Firefox container');
  });

  it('Chrome: nothing, also for a tab that kept its container from a backup', () => {
    containers();
    expect(screen.queryAllByRole('img', { name: 'In a Firefox container' })).toEqual([]);
  });
});

describe('the mark of a window opened from the archive', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  function fromArchive() {
    const tree = new TestTree();
    tree.window('g', { chromeWindowId: 1 });
    tree.tab('a', 'g', { chromeTabId: 10, title: 'Bat' });
    tree.tab('b', 'g', { title: 'Microbat' });
    tree.window('w', { chromeWindowId: 2, name: 'Work' });
    tree.tab('c', 'w', { chromeTabId: 20, title: 'Mail' });
    const g = tree.nodes.get('g')!;
    tree.nodes.set('g', {
      ...g,
      fromArchive: ghostPrint((id) => tree.nodes.get(id), 'g'),
    } as TreeNode);
    const view = connectedView(tree.nodes);
    draw(view.client, 'g', 'w');
    return view;
  }

  it('is read out with what closing does, and a click keeps the window', async () => {
    const { sent } = fromArchive();
    const mark = screen.getByRole('img', { name: /^From archive: goes back to the archive/ });
    expect(mark.textContent).toBe('From archive');
    expect(mark.getAttribute('title')).toMatch(/Click to keep it in the list/);
    await fireEvent.click(mark);
    expect(sent.filter((m) => m.type === 'keep-from-archive')).toEqual([
      { type: 'keep-from-archive', nodeIds: ['g'] },
    ]);
    // The click is the mark's own: it does not act on the row (open, bring to front).
    expect(sent.filter((m) => m.type === 'activate')).toEqual([]);
  });

  it('frames every row of that window, and nothing of another', () => {
    fromArchive();
    const framed = (id: string) =>
      document.querySelector(`.row[data-id="${id}"]`)!.closest('li')!.classList.contains('ghost');
    expect(['g', 'a', 'b'].map(framed)).toEqual([true, true, true]);
    expect(['w', 'c'].map(framed)).toEqual([false, false]);
    expect(screen.getAllByRole('img', { name: /^From archive/ })).toHaveLength(1);
  });
});

describe('the mark of a window just closed', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  /** A window from the archive (g), one with open tabs only (o), one with a saved tab (s). */
  function closing() {
    const tree = new TestTree();
    tree.window('g', { chromeWindowId: 1 });
    tree.tab('a', 'g', { chromeTabId: 10, title: 'Bat' });
    tree.tab('b', 'g', { title: 'Microbat' });
    tree.window('o', { chromeWindowId: 2 });
    tree.tab('c', 'o', { chromeTabId: 20, title: 'Mail' });
    tree.window('s', { chromeWindowId: 3 });
    tree.tab('d', 's', { chromeTabId: 30, title: 'News' });
    tree.tab('e', 's', { title: 'Saved' });
    tree.window('k', { chromeWindowId: 4, name: 'Work' });
    tree.tab('f', 'k', { chromeTabId: 40, title: 'Docs' });
    const g = tree.nodes.get('g')!;
    tree.nodes.set('g', {
      ...g,
      fromArchive: ghostPrint((id) => tree.nodes.get(id), 'g'),
    } as TreeNode);
    const close = (nodes: Map<string, TreeNode>) => {
      for (const id of ['g', 'o', 's', 'k']) {
        nodes.set(id, { ...nodes.get(id)!, closingSince: 1000 } as TreeNode);
      }
    };
    const view = connectedView(tree.nodes);
    draw(view.client, 'g', 'o', 's', 'k');
    return { ...view, tree, close };
  }

  const framed = (id: string) =>
    document.querySelector(`.row[data-id="${id}"]`)!.closest('li')!.classList.contains('ghost');

  it('a window from the archive keeps its frame and says it is going to the archive', async () => {
    const { tree, close, receive } = closing();
    expect(screen.getByRole('img', { name: /^From archive/ })).toBeTruthy();
    const nodes = new Map(tree.nodes);
    close(nodes);
    receive({ type: 'snapshot', nodes: [...nodes.values()] });
    await tick();
    expect(screen.queryByRole('img', { name: /^From archive/ })).toBeNull();
    const mark = screen
      .getAllByRole('img', { name: 'Going to the archive' })
      .find((m) => m.closest('.row')!.getAttribute('data-id') === 'g')!;
    expect(mark.textContent?.trim()).toBe('Going to the archive');
    expect(mark.getAttribute('title')).toMatch(/goes to the archive/);
    expect(['g', 'a', 'b'].map(framed)).toEqual([true, true, true]);
  });

  it('every other window closing says what becomes of it, framed the same', async () => {
    const { tree, close, receive, sent } = closing();
    expect(['o', 's', 'k'].map(framed)).toEqual([false, false, false]);
    const nodes = new Map(tree.nodes);
    close(nodes);
    receive({ type: 'snapshot', nodes: [...nodes.values()] });
    await tick();
    const markOf = (id: string) =>
      document.querySelector(`.row[data-id="${id}"]`)!.querySelector('.closing-mark');
    expect(markOf('o')!.getAttribute('aria-label')).toBe('Going to the archive');
    expect(markOf('s')!.getAttribute('aria-label')).toBe('Open tabs to the archive');
    expect(markOf('k')!.getAttribute('aria-label')).toBe('Stays in the list');
    expect(screen.getAllByRole('img', { name: 'Going to the archive' })).toHaveLength(2);
    expect(['o', 'c', 's', 'd', 'e', 'k', 'f'].every(framed)).toBe(true);
    // Only the window from the archive shows its ghost.
    expect(markOf('g')!.querySelector('svg')).not.toBeNull();
    expect(markOf('o')!.querySelector('svg')).toBeNull();
    // The mark does nothing on a click.
    await fireEvent.click(markOf('g')!);
    expect(sent.filter((m) => m.type === 'keep-from-archive')).toEqual([]);
  });

  it('a window from the archive that will be kept does not claim the archive', async () => {
    const { tree, receive } = closing();
    const nodes = new Map(tree.nodes);
    nodes.set('g', { ...nodes.get('g')!, fromArchive: 'kept', closingSince: 1000 } as TreeNode);
    receive({ type: 'snapshot', nodes: [...nodes.values()] });
    await tick();
    const mark = document.querySelector('.row[data-id="g"]')!.querySelector('.closing-mark')!;
    expect(mark.getAttribute('aria-label')).toBe('Stays in the list');
  });

  it('once decided, the marks and frames go', async () => {
    const { tree, close, receive } = closing();
    const nodes = new Map(tree.nodes);
    close(nodes);
    receive({ type: 'snapshot', nodes: [...nodes.values()] });
    await tick();
    expect(document.querySelectorAll('.closing-mark')).toHaveLength(4);
    // What closing did: g and o in the archive, s and k saved windows.
    const done = new Map(tree.nodes);
    const unlink = (id: string, extra: object = {}) =>
      done.set(id, {
        ...done.get(id)!,
        chromeWindowId: null,
        closingSince: undefined,
        fromArchive: undefined,
        ...extra,
      } as TreeNode);
    unlink('g', { archivedAt: 2000 });
    unlink('o', { archivedAt: 2000 });
    unlink('s');
    unlink('k');
    for (const tab of ['a', 'c', 'd', 'f']) {
      done.set(tab, { ...done.get(tab)!, chromeTabId: null } as TreeNode);
    }
    receive({ type: 'snapshot', nodes: [...done.values()] });
    await tick();
    expect(document.querySelectorAll('.closing-mark')).toHaveLength(0);
    expect(document.querySelectorAll('li.ghost')).toHaveLength(0);
    expect(screen.queryByRole('img', { name: /archive|Stays/ })).toBeNull();
  });
});

describe('the mark of a window that opens again with its next tab', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  /** A window worked through tab by tab: its last open tab (a) and a saved one (b). */
  function tabByTab() {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('a', 'w', { chromeTabId: 10, title: 'Bat' });
    tree.tab('b', 'w', { title: 'Microbat' });
    const view = connectedView(tree.nodes);
    draw(view.client, 'w');
    return { ...view, tree };
  }

  const markOf = () => screen.queryByRole('img', { name: 'Opening the next tab …' });

  it('shows from the closing until the window is open again, in place of what closing does', async () => {
    const { tree, receive } = tabByTab();
    receive({ type: 'next-opening', windows: [{ windowId: 'w', tabId: 'b' }] });
    await tick();
    // The window is still open: nothing yet.
    expect(markOf()).toBeNull();
    const closed = new Map(tree.nodes);
    closed.delete('a');
    closed.set('w', { ...closed.get('w')!, children: ['b'], closingSince: 1000 } as TreeNode);
    receive({ type: 'snapshot', nodes: [...closed.values()] });
    await tick();
    const mark = markOf()!;
    expect(mark.textContent?.trim()).toBe('Opening the next tab …');
    expect(mark.getAttribute('title')).toMatch(/opens again in a moment/);
    expect(mark.querySelector('.spinner')!.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByRole('img', { name: 'Stays in the list' })).toBeNull();
    // Kept as a saved window, not open yet: still shown.
    const saved = new Map(closed);
    saved.set('w', {
      ...saved.get('w')!,
      chromeWindowId: null,
      closingSince: undefined,
    } as TreeNode);
    receive({ type: 'snapshot', nodes: [...saved.values()] });
    await tick();
    expect(markOf()).not.toBeNull();
    // Open again with the next tab.
    const open = new Map(saved);
    open.set('w', { ...open.get('w')!, chromeWindowId: 2 } as TreeNode);
    open.set('b', { ...open.get('b')!, chromeTabId: 20 } as TreeNode);
    receive({ type: 'snapshot', nodes: [...open.values()] });
    await tick();
    expect(markOf()).toBeNull();
  });

  it('the next tab shows it too, until it is open', async () => {
    const { tree, receive } = tabByTab();
    const tabMark = () => screen.queryByRole('img', { name: 'Opens in a moment' });
    receive({ type: 'next-opening', windows: [{ windowId: 'w', tabId: 'b' }] });
    await tick();
    expect(tabMark()).toBeNull();
    const closed = new Map(tree.nodes);
    closed.delete('a');
    closed.set('w', { ...closed.get('w')!, children: ['b'], chromeWindowId: null } as TreeNode);
    receive({ type: 'snapshot', nodes: [...closed.values()] });
    await tick();
    const mark = tabMark()!;
    expect(mark.closest('.row')!.getAttribute('data-id')).toBe('b');
    expect(mark.textContent?.trim()).toBe('Opens in a moment');
    expect(mark.getAttribute('title')).toMatch(/with this tab/);
    expect(mark.querySelector('.spinner')!.getAttribute('aria-hidden')).toBe('true');
    // Open again with it.
    const open = new Map(closed);
    open.set('w', { ...open.get('w')!, chromeWindowId: 2 } as TreeNode);
    open.set('b', { ...open.get('b')!, chromeTabId: 20 } as TreeNode);
    receive({ type: 'snapshot', nodes: [...open.values()] });
    await tick();
    expect(tabMark()).toBeNull();
  });

  it('goes when the background says no next tab opens, and what closing does shows again', async () => {
    const { tree, receive } = tabByTab();
    const closed = new Map(tree.nodes);
    closed.set('w', { ...closed.get('w')!, closingSince: 1000 } as TreeNode);
    receive({ type: 'snapshot', nodes: [...closed.values()] });
    receive({ type: 'next-opening', windows: [{ windowId: 'w', tabId: 'b' }] });
    await tick();
    expect(markOf()).not.toBeNull();
    receive({ type: 'next-opening', windows: [] });
    await tick();
    expect(markOf()).toBeNull();
    expect(document.querySelector('.closing-mark')!.getAttribute('aria-label')).toBe(
      'Open tabs to the archive',
    );
  });
});

describe('the mark of an unloaded tab', () => {
  beforeEach(() => fakeBrowser.reset());

  it('an open unloaded tab has it, read out and as a tooltip; a loaded or saved one not', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, name: 'Work' });
    tree.tab('a', 'w', { chromeTabId: 10, title: 'Asleep', discarded: true });
    tree.tab('b', 'w', { chromeTabId: 11, title: 'Awake' });
    // A saved tab with the field left over: only an open tab is unloaded.
    tree.tab('c', 'w', { title: 'Saved', discarded: true });
    const { client } = connectedView(tree.nodes);
    draw(client, 'w');
    const name = 'Unloaded: the page loads when you go to the tab';
    const marks = screen.getAllByRole('img', { name });
    expect(marks).toHaveLength(1);
    expect(marks[0]!.closest('.row')?.getAttribute('data-id')).toBe('a');
    expect(marks[0]!.getAttribute('title')).toBe(name);
  });
});

describe('the mark of a window kept in the list', () => {
  beforeEach(() => fakeBrowser.reset());

  it('an unnamed kept window has it, open or saved, read out and as a tooltip; no other', () => {
    const tree = new TestTree();
    tree.window('open', { chromeWindowId: 1, keepInList: true });
    tree.window('saved', { keepInList: true });
    tree.window('named', { name: 'Work', keepInList: true });
    tree.window('plain');
    for (const id of ['open', 'saved', 'named', 'plain']) tree.tab(`${id}-1`, id, { title: id });
    const { client } = connectedView(tree.nodes);
    draw(client, 'open', 'saved', 'named', 'plain');
    const name = /^Kept in the list: stays with all its tabs when you close it/;
    const marks = screen.getAllByRole('img', { name });
    expect(marks.map((mark) => mark.closest('.row')?.getAttribute('data-id'))).toEqual([
      'open',
      'saved',
    ]);
    expect(marks[0]!.getAttribute('title')).toMatch(name);
  });
});

describe('the hover buttons of an open entry', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  it('close and keep in a normal list; under the private windows only closing', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, name: 'Work' });
    tree.tab('a', 'w', { chromeTabId: 10, title: 'Example' });
    tree.window('p', { chromeWindowId: 2, name: 'Secret', listId: PRIVATE_LIST });
    tree.tab('b', 'p', { chromeTabId: 20, title: 'Hidden' });
    const { client } = connectedView(tree.nodes);
    draw(client, 'w', 'p');
    const buttons = (id: string) =>
      [...document.querySelectorAll(`.row[data-id="${id}"] button.action`)].map((b) =>
        b.getAttribute('aria-label'),
      );
    expect(buttons('w')).toContain('Close window and keep it');
    expect(buttons('a')).toContain('Close tab and keep it');
    expect(buttons('w')).toContain('Close window and delete it from the list');
    for (const id of ['p', 'b']) {
      expect(buttons(id).filter((label) => label?.includes('keep'))).toEqual([]);
    }
    expect(buttons('p')).toContain('Close window');
    expect(buttons('b')).toContain('Close tab');
  });
});

describe('what a row shows of the view', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  const row = (id: string) => document.querySelector<HTMLElement>(`.row[data-id="${id}"]`)!;
  const stop = (id: string) => row(id).querySelector('[role="treeitem"]')!.getAttribute('tabindex');

  it('the selection, the focus, the tab stop, the menu and a drag reach their rows', async () => {
    const { client } = view();
    draw(client, 'w');
    await tick();
    expect(row('a').matches('.selected, .focused, .menu-target, .dragging')).toBe(false);
    // Before any focus the first row of the view is the one Tab reaches.
    expect([stop('w'), stop('a'), stop('n')]).toEqual(['0', '-1', '-1']);

    client.select('a');
    client.focusRow('a');
    await tick();
    expect(row('a').matches('.selected.focused')).toBe(true);
    expect(row('n').matches('.selected, .focused')).toBe(false);
    expect([stop('w'), stop('a'), stop('n')]).toEqual(['-1', '0', '-1']);

    // The mouse hides the focus; another row gets it, the menu and a drag beside it.
    client.showFocus = false;
    client.select('n', { toggle: true });
    client.contextMenu = { nodeId: 'n', x: 0, y: 0 };
    client.dragIds = ['a'];
    await tick();
    expect(row('a').matches('.selected.dragging:not(.focused)')).toBe(true);
    expect(row('n').matches('.selected.menu-target:not(.dragging)')).toBe(true);
    expect([stop('a'), stop('n')]).toEqual(['-1', '0']);

    client.dropTarget = { id: 'n', position: 'before' };
    await tick();
    expect(row('n').matches('.drop-before')).toBe(true);
    expect(row('a').matches('.drop-before')).toBe(false);

    client.selection.clear();
    client.contextMenu = undefined;
    client.dragIds = [];
    client.dropTarget = undefined;
    await tick();
    expect(document.querySelector('.selected, .menu-target, .dragging, .drop-before')).toBeNull();
  });

  it('an icon that finishes loading after its row went away changes nothing', async () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', {
      chromeTabId: 10,
      title: 'Example',
      url: 'https://example.com/',
      favIconUrl: 'https://example.com/favicon.ico',
    });
    const { client, receive } = connectedView(tree.nodes);
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { unmount } = draw(client, 'w');
    await tick();
    const image = document.querySelector<HTMLImageElement>('.row[data-id="a"] img.favicon');
    expect(image).not.toBeNull();
    unmount();
    // The tab changed meanwhile: what the row derived from it is out of date.
    tree.tab('b', 'w', { chromeTabId: 11, title: 'Other' });
    receive({
      type: 'snapshot',
      nodes: [...tree.nodes.values()].map((node) =>
        node.id === 'a' ? { ...node, url: 'https://example.org/' } : node,
      ),
    });
    await tick();
    // The lazy image loads after the virtual list dropped its row (scrolled away, folded).
    image!.dispatchEvent(new Event('load'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(warned.mock.calls.map((call) => String(call[0]))).toEqual([]);
  });

  it('a site icon that finishes loading after its row went away changes nothing', async () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, collapsed: true });
    for (const [id, site] of [
      ['a', 'example.com'],
      ['b', 'example.org'],
    ] as const) {
      tree.tab(id, 'w', {
        chromeTabId: id === 'a' ? 10 : 11,
        title: site,
        url: `https://${site}/`,
        favIconUrl: `https://${site}/favicon.ico`,
      });
    }
    const { client } = connectedView(tree.nodes);
    client.windowLabel = 'favicons';
    const { unmount } = draw(client, 'w');
    await tick();
    const icons = [
      ...document.querySelectorAll<HTMLImageElement>('.row[data-id="w"] img.site-icon'),
    ];
    expect(icons.length).toBeGreaterThan(0);
    icons[0]!.dispatchEvent(new Event('load'));
    const asked = toneAsked.count;
    expect(asked).toBeGreaterThan(0);
    unmount();
    icons[1 % icons.length]!.dispatchEvent(new Event('load'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(toneAsked.count).toBe(asked);
  });

  it('a row that goes away is no longer told', async () => {
    const { client } = view();
    const { unmount } = draw(client, 'w');
    await tick();
    expect(client.rows.size).toBe(3);
    unmount();
    expect(client.rows.size).toBe(0);
  });
});

describe('the twisty under a filter', () => {
  beforeEach(() => fakeBrowser.reset());

  /** The open window "Work", folded, with an open tab and a saved one. */
  function folded() {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, name: 'Work', collapsed: true });
    tree.tab('a', 'w', { chromeTabId: 10, title: 'Example' });
    tree.tab('b', 'w', { title: 'Saved page' });
    return connectedView(tree.nodes);
  }
  const twisty = () => document.querySelector<HTMLButtonElement>('.row[data-id="w"] .toggle')!;
  const item = () => document.querySelector('.row[data-id="w"] [role="treeitem"]')!;
  const folds = (sent: FromViewMessage[]) => sent.filter((m) => m.type === 'set-collapsed');

  it('under the state filter alone it folds and unfolds the window shown as it is', async () => {
    const { client, sent } = folded();
    draw(client, 'w');
    client.setStateFilter('open');
    await tick();
    expect(twisty().getAttribute('aria-expanded')).toBe('false');
    expect(item().getAttribute('aria-expanded')).toBe('false');
    expect(twisty().getAttribute('aria-disabled')).toBeNull();
    await fireEvent.click(twisty());
    expect(folds(sent)).toEqual([{ type: 'set-collapsed', nodeId: 'w', collapsed: false }]);
  });

  it('where a search holds the window open, it says so and changes nothing', async () => {
    const { client, sent } = folded();
    draw(client, 'w');
    client.setSearch('example', { now: true });
    await tick();
    // Shown open, as the row below it is, though the window is folded.
    expect(document.querySelector('.row[data-id="a"]')).not.toBeNull();
    expect(twisty().getAttribute('aria-expanded')).toBe('true');
    expect(item().getAttribute('aria-expanded')).toBe('true');
    expect(twisty().classList.contains('collapsed')).toBe(false);
    expect(twisty().getAttribute('aria-disabled')).toBe('true');
    await fireEvent.click(twisty());
    expect(folds(sent)).toEqual([]);
  });

  it('where the state filter opens the window to lead to a match, the same', async () => {
    const { client, sent } = folded();
    draw(client, 'w');
    // The window is open, not saved: it opens only to show the saved tab.
    client.setStateFilter('saved');
    await tick();
    expect(document.querySelector('.row[data-id="b"]')).not.toBeNull();
    expect(twisty().getAttribute('aria-expanded')).toBe('true');
    expect(twisty().getAttribute('aria-disabled')).toBe('true');
    await fireEvent.click(twisty());
    expect(folds(sent)).toEqual([]);
  });

  it('a folded section shows open under the state filter, which hides no window behind it', async () => {
    const tree = new TestTree();
    tree.separator('s', undefined, { collapsed: true });
    tree.window('w', { chromeWindowId: 1, name: 'Work' });
    tree.tab('a', 'w', { chromeTabId: 10, title: 'Example' });
    const { client, sent } = connectedView(tree.nodes);
    draw(client, 's', 'w');
    await tick();
    const head = () => document.querySelector<HTMLButtonElement>('.row[data-id="s"] .toggle')!;
    expect(head().getAttribute('aria-expanded')).toBe('false');
    client.setStateFilter('open');
    await tick();
    expect(head().getAttribute('aria-expanded')).toBe('true');
    expect(head().getAttribute('aria-disabled')).toBe('true');
    await fireEvent.click(head());
    expect(folds(sent)).toEqual([]);
  });

  it('in the whole tree, a window without a match folds and unfolds as without a search', async () => {
    const { client, sent } = folded();
    client.setSearchMode('context');
    draw(client, 'w');
    client.setSearch('nothing like it', { now: true });
    await tick();
    expect(client.inContext).toBe(true);
    expect(twisty().getAttribute('aria-expanded')).toBe('false');
    expect(twisty().getAttribute('aria-disabled')).toBeNull();
    expect(twisty().title).toBe('');
    await fireEvent.click(twisty());
    expect(folds(sent)).toEqual([{ type: 'set-collapsed', nodeId: 'w', collapsed: false }]);
    // One holding a match stays open, and the arrow says why.
    client.setSearch('example', { now: true });
    await tick();
    expect(twisty().getAttribute('aria-disabled')).toBe('true');
    expect(twisty().title).toBe('Stays open while the search or the filter shows something in it');
  });

  it('in the whole tree, a section heading folds and says what it shows', async () => {
    const tree = new TestTree();
    tree.separator('s', undefined, { collapsed: true });
    tree.window('w', { chromeWindowId: 1, name: 'Work' });
    tree.tab('a', 'w', { chromeTabId: 10, title: 'Example' });
    tree.window('v', { chromeWindowId: 2, name: 'Other' });
    tree.tab('c', 'v', { chromeTabId: 11, title: 'Elsewhere' });
    const { client, sent } = connectedView(tree.nodes);
    client.setSearchMode('context');
    draw(client, 's', 'w', 'v');
    client.setSearch('example', { now: true });
    await tick();
    const head = () => document.querySelector<HTMLButtonElement>('.row[data-id="s"] .toggle')!;
    // Folded with a match in it: the match shows, the arrow says folded and unfolds it.
    expect(head().getAttribute('aria-expanded')).toBe('false');
    expect(head().getAttribute('aria-disabled')).toBeNull();
    await fireEvent.click(head());
    expect(folds(sent)).toEqual([{ type: 'set-collapsed', nodeId: 's', collapsed: false }]);
  });
});

describe('the reading mark of a window worked tab by tab', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  it('"Opens next" at the saved tab that opens next, with its name for screen readers', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('a', 'w', { chromeTabId: 10, title: 'Reading', readingMark: true });
    tree.tab('b', 'w', { title: 'Next one' });
    tree.tab('c', 'w', { title: 'Later' });
    const { client } = connectedView(tree.nodes);
    draw(client, 'w');
    const marks = screen.getAllByRole('img', { name: 'Tab by tab: opens next' });
    expect(marks).toHaveLength(1);
    expect(marks[0]!.closest('li')?.textContent).toContain('Next one');
    expect(marks[0]!.getAttribute('title')).toBe('Tab by tab: opens next');
    expect(marks[0]!.textContent).toContain('Opens next');
  });

  it('at random only on a marked saved tab; none while tab by tab is off', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'random' });
    tree.tab('a', 'w', { chromeTabId: 10, readingMark: true });
    tree.tab('b', 'w');
    tree.window('v');
    tree.tab('c', 'v', { readingMark: true });
    const { client } = connectedView(tree.nodes);
    draw(client, 'w', 'v');
    expect(screen.queryAllByRole('img', { name: 'Tab by tab: opens next' })).toHaveLength(0);
  });
});

describe('the places in the queue of a window worked tab by tab', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  /** a is being read; c, b wait; d, e are saved, e below d; another window with x. */
  function queued() {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('a', 'w', { chromeTabId: 10, readingMark: true });
    tree.tab('b', 'w', { queueOrder: 2 });
    tree.tab('c', 'w', { queueOrder: 1 });
    tree.tab('d', 'w');
    tree.tab('e', 'd');
    tree.window('v', { nextOnClose: 'order' });
    tree.tab('x', 'v');
    tree.tab('y', 'v');
    const view = connectedView(tree.nodes);
    draw(view.client, 'w', 'v');
    return view;
  }
  const row = (id: string) => document.querySelector<HTMLElement>(`.row[data-id="${id}"]`)!;
  const mark = (id: string) => row(id).querySelector<HTMLElement>('[data-queue-place]');
  const aim = (id: string) => fireEvent.dragOver(mark(id)!, { clientY: 2 });

  it('"Opens next" for the first, numbers for the others, with a name; none on other tabs', () => {
    queued();
    expect(mark('c')?.getAttribute('aria-label')).toBe('Tab by tab: opens next');
    expect(mark('b')?.textContent.trim()).toBe('2');
    expect(mark('b')?.getAttribute('aria-label')).toBe('Tab by tab: place 2 in the queue');
    for (const id of ['a', 'd', 'e', 'y']) expect(mark(id)).toBeNull();
    expect(mark('x')?.getAttribute('aria-label')).toBe('Tab by tab: opens next');
  });

  it('a tab dropped on a number goes there in the queue, not to another place in the tree', async () => {
    const { client, sent } = queued();
    await fireEvent.dragStart(row('d'));
    expect(mark('b')!.className).toContain('grows');
    expect(mark('x')!.className).not.toContain('grows');
    await aim('b');
    expect(mark('b')!.textContent.trim()).toBe('Queue at place 2');
    expect(client.dropTarget).toBeUndefined();
    sent.length = 0;
    await fireEvent.drop(mark('b')!);
    expect(sent).toEqual([{ type: 'queue', nodeIds: ['d'], move: 2 }]);
    expect(client.queueTarget).toBeUndefined();
    expect(mark('b')!.textContent.trim()).toBe('2');
  });

  it('each selected tab goes, also one below another selected tab', async () => {
    const { client, sent } = queued();
    client.select('d');
    client.select('e', { toggle: true });
    await tick();
    await fireEvent.dragStart(row('d'));
    await aim('c');
    sent.length = 0;
    await fireEvent.drop(mark('c')!);
    expect(sent).toEqual([{ type: 'queue', nodeIds: ['d', 'e'], move: 1 }]);
  });

  it('beside the number, over another window or with an open tab it is a move in the tree', async () => {
    const { client } = queued();
    await fireEvent.dragStart(row('d'));
    await aim('b');
    expect(client.queueTarget).toBe('b');
    await fireEvent.dragOver(row('b'), { clientY: 2 });
    expect(client.queueTarget).toBeUndefined();
    expect(mark('b')!.textContent.trim()).toBe('2');
    await aim('x');
    expect(client.queueTarget).toBeUndefined();
    await aim('b');
    await fireEvent.dragEnd(row('d'));
    expect(client.queueTarget).toBeUndefined();
    await fireEvent.dragStart(row('a'));
    expect(mark('b')!.className).not.toContain('grows');
    await aim('b');
    expect(client.queueTarget).toBeUndefined();
  });

  /**
   * p with tabs below it: p1 (p1a third in the queue), p2 (opens next), p3 (second); q beside
   * it, fourth.
   */
  function below(labs: Partial<TreeClient['drag']['labs']> = {}) {
    const tree = new TestTree();
    tree.window('w', { nextOnClose: 'order' });
    tree.tab('p', 'w');
    tree.tab('p1', 'p');
    tree.tab('p1a', 'p1', { queueOrder: 3 });
    tree.tab('p2', 'p', { queueOrder: 1 });
    tree.tab('p3', 'p', { queueOrder: 2 });
    tree.tab('p4', 'p');
    tree.tab('q', 'w', { queueOrder: 4 });
    const view = connectedView(tree.nodes);
    view.client.drag.labs = { ...view.client.drag.labs, ...labs };
    draw(view.client, 'w');
    return view;
  }
  const grown = () =>
    [...document.querySelectorAll<HTMLElement>('.row:has(.grows)')].map((one) => one.dataset.id);
  /** The rows in the page, those folded away with a star. */
  const drawn = () =>
    [...document.querySelectorAll<HTMLElement>('.row')].map(
      (one) => one.dataset.id + (one.closest('li')!.classList.contains('folded') ? '*' : ''),
    );

  it('the places of tabs below the dragged one take it, beside them nothing lands', async () => {
    const { client, sent } = below();
    await fireEvent.dragStart(row('p'));
    expect(grown()).toEqual(['p1a', 'p2', 'p3', 'q']);
    // Dimmed with it, but for the number.
    expect(row('p3').className).toContain('dragging');
    expect(row('p3').className).toContain('takes-queue');
    expect(row('p4').className).not.toContain('takes-queue');
    await aim('p3');
    expect(mark('p3')!.textContent.trim()).toBe('Queue at place 2');
    await fireEvent.dragOver(row('p3'), { clientY: 2 });
    expect([client.queueTarget, client.dropTarget]).toEqual([undefined, undefined]);
    expect(client.drag.refusal).toBe('here');
    sent.length = 0;
    await fireEvent.drop(row('p3'));
    expect(sent).toEqual([]);
    await fireEvent.dragStart(row('p'));
    await aim('p3');
    await fireEvent.drop(mark('p3')!);
    expect(sent).toEqual([{ type: 'queue', nodeIds: ['p'], move: 2 }]);
  });

  it('the places of the dragged tabs themselves take nothing, also below another of them', async () => {
    const { client } = below();
    client.select('p');
    client.select('p3', { toggle: true });
    await tick();
    await fireEvent.dragStart(row('p'));
    expect(grown()).toEqual(['p1a', 'p2', 'q']);
    await aim('p3');
    expect(client.queueTarget).toBeUndefined();
  });

  it('the mark of a gap goes where the pointer comes to a row inside the dragged entry', async () => {
    const { client } = below();
    await fireEvent.dragStart(row('p'));
    client.dropTarget = { id: 'q', position: 'before' };
    await fireEvent.dragOver(row('p4'), { clientY: 2 });
    expect(client.dropTarget).toBeUndefined();
    // The preview of an experiment keeps its room, empty: nothing moves, nothing is promised.
    client.drag.labs = { ...client.drag.labs, dropPlaces: 'preview' };
    client.dropTarget = { id: 'q', position: 'before' };
    await fireEvent.dragOver(row('q'), { clientY: 2 });
    const ghost = () => document.querySelector('[data-drop-ghost]')!;
    expect(ghost().className).not.toContain('empty');
    // (Not by fireEvent: the test page's drag events do not say where the pointer goes.)
    row('q').dispatchEvent(
      new MouseEvent('dragleave', { bubbles: true, relatedTarget: row('p4') }),
    );
    await tick();
    await fireEvent.dragOver(row('p4'), { clientY: 2 });
    expect(ghost().className).toContain('empty');
    // Nor does the row it stands at say that it takes it.
    expect(document.querySelector('.drop-before')).toBeNull();
    await aim('p3');
    expect(ghost().className).toContain('empty');
  });

  it('folding away, the rows with a place stay, with those they hang on', async () => {
    const { client } = below({ dropFold: true });
    await fireEvent.dragStart(row('p'));
    await vi.waitFor(() => expect(client.drag.folded).toBe(true));
    await tick();
    expect(drawn()).toEqual(['w', 'p', 'p1', 'p1a', 'p2', 'p3', 'q']);
    client.drag.copying = true;
    await tick();
    expect(drawn()).toEqual(['w', 'p', 'p1', 'p1a', 'p2', 'p3', 'p4', 'q']);
    client.drag.copying = false;
    await fireEvent.dragEnd(row('p'));
    expect(drawn()).toHaveLength(8);
    // Its own place takes nothing: it folds with it.
    await fireEvent.dragStart(row('p3'));
    await vi.waitFor(() => expect(client.drag.folded).toBe(true));
    await tick();
    expect(drawn()).toEqual(['w', 'p', 'p1', 'p1a', 'p2', 'p3*', 'p4', 'q']);
  });

  it('a right-click on the number opens the menu with the entries of the queue', async () => {
    const { client } = queued();
    await fireEvent.contextMenu(mark('b')!);
    expect(client.contextMenu).toMatchObject({ nodeId: 'b', choosing: 'queue' });
    await fireEvent.contextMenu(row('b'));
    expect(client.contextMenu?.choosing).toBeUndefined();
  });

  it('says where a tab is after a change, for a moment', async () => {
    vi.useFakeTimers();
    try {
      const { client, receive } = queued();
      client.send({ type: 'queue', nodeIds: ['b'], move: 'up' });
      const b = client.nodes.get('b')!;
      const c = client.nodes.get('c')!;
      // Nothing before the background has done it, also not for another change meanwhile.
      await tick();
      expect(client.queueSaid).toBe('');
      receive({ type: 'patch', upserts: [{ ...c, title: 'New' } as TreeNode], deletes: [] });
      await vi.advanceTimersByTimeAsync(2500);
      expect(client.queueSaid).toBe('');
      receive({ type: 'patch', upserts: [{ ...b, queueOrder: 0 } as TreeNode], deletes: [] });
      await tick();
      expect(client.queueSaid).toBe('Tab by tab: place 1 in the queue');
      await vi.advanceTimersByTimeAsync(2500);
      expect(client.queueSaid).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says nothing for a change that changes nothing or never comes; "Clear queue" is said', async () => {
    vi.useFakeTimers();
    try {
      const { client, receive } = queued();
      const b = client.nodes.get('b')! as TabNode;
      const c = client.nodes.get('c')! as TabNode;
      const renumbered = [
        { ...b, queueOrder: 8 },
        { ...c, queueOrder: 7 },
      ];
      client.send({ type: 'queue', nodeIds: ['b'], move: 'end' });
      receive({ type: 'patch', upserts: renumbered, deletes: [] });
      await tick();
      expect(client.queueSaid).toBe('');
      client.send({ type: 'queue', nodeIds: ['b'], move: 'remove' });
      await vi.advanceTimersByTimeAsync(6000);
      receive({ type: 'patch', upserts: [b, c], deletes: [] });
      await tick();
      expect(client.queueSaid).toBe('');
      client.send({ type: 'clear-queue', nodeId: 'w' });
      await tick();
      expect(client.queueSaid).toBe('');
      const cleared = [b, c].map((one) => ({
        ...one,
        queueOrder: undefined,
        readingMark: undefined,
      }));
      receive({ type: 'patch', upserts: cleared, deletes: [] });
      await tick();
      expect(client.queueSaid).toBe('The queue is empty');
    } finally {
      vi.useRealTimers();
    }
  });

  it('several dropped on a later number: the label names the place they get', async () => {
    const { client } = queued();
    const { receive } = client as unknown as { receive(message: unknown): void };
    const d = client.nodes.get('d')! as TabNode;
    receive.call(client, { type: 'patch', upserts: [{ ...d, queueOrder: 99 }], deletes: [] });
    await tick();
    client.select('b');
    client.select('c', { toggle: true });
    await tick();
    await fireEvent.dragStart(row('b'));
    await aim('d');
    // d alone stays, so they come right behind it.
    expect(mark('d')!.textContent.trim()).toBe('Queue at place 2');
  });
});

describe('a tab marked "Open with the window"', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  it('shows it, with its name for screen readers, only where the mark counts', () => {
    const tree = new TestTree();
    tree.window('w', { locked: true });
    tree.tab('a', 'w', { title: 'Marked', startTab: true });
    tree.tab('b', 'w', { title: 'Not marked' });
    tree.window('v');
    tree.tab('c', 'v', { startTab: true });
    const { client } = connectedView(tree.nodes);
    draw(client, 'w', 'v');
    const marks = screen.getAllByRole('img', { name: 'Opens with the window' });
    expect(marks).toHaveLength(1);
    expect(marks[0]!.closest('li')?.textContent).toContain('Marked');
    expect(marks[0]!.getAttribute('title')).toBe('Opens with the window');
  });

  it('pinned too: shows the pin and the mark, which says what it is for there', () => {
    const tree = new TestTree();
    tree.window('w', { locked: true });
    tree.tab('a', 'w', { pinned: true, startTab: true });
    tree.tab('b', 'w', { pinned: true });
    const { client } = connectedView(tree.nodes);
    draw(client, 'w');
    expect(screen.getAllByRole('img', { name: 'Pinned in the browser' })).toHaveLength(2);
    const name = 'Opens with the window, also once it is unpinned';
    expect(screen.getByRole('img', { name }).getAttribute('title')).toBe(name);
    expect(screen.queryByRole('img', { name: 'Opens with the window' })).toBeNull();
  });
});
