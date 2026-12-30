/**
 * Which history the Undo and Redo buttons and Ctrl+Z mean in the whole tree view: by the entry
 * chosen, and right after an action by that action, until the user chooses something else.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import { listId, TestTree } from '@/lib/tree/test-tree';
import { PRIVATE_LIST, type NodeId, type TreeNode, type WindowNode } from '@/lib/tree/types';
import type { UndoHistory } from '@/lib/undo-history';
import App from './App.svelte';

/** Normal: w (a, b); private: p (x, y). */
function sample() {
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('a', 'w', { chromeTabId: 1 });
  tree.tab('b', 'w', { chromeTabId: 2 });
  tree.window('p', { listId: PRIVATE_LIST, chromeWindowId: 9 });
  tree.tab('x', 'p', { chromeTabId: 8 });
  tree.tab('y', 'p', { chromeTabId: 9 });
  return tree.nodes;
}
const history = (undo?: string, redo?: string): UndoHistory => ({
  undo: undo ? [{ id: undo, label: undo, at: 0 }] : [],
  redo: redo ? [{ id: redo, label: redo, at: 0 }] : [],
});

async function treeView({
  panelIn,
  nodes = sample(),
}: { panelIn?: 'private' | 'normal'; nodes?: ReadonlyMap<NodeId, TreeNode> } = {}) {
  if (panelIn) {
    vi.stubGlobal('location', { ...window.location, search: '?panel=1', href: 'x:/tree?panel=1' });
    vi.spyOn(browser.windows, 'getCurrent').mockResolvedValue({
      id: panelIn === 'private' ? 9 : 1,
      incognito: panelIn === 'private',
    } as never);
  }
  const listeners: ((message: ToViewMessage) => void)[] = [];
  const sent: FromViewMessage[] = [];
  const port = {
    name: 'tree-view',
    postMessage: (message: FromViewMessage) => sent.push(message),
    onMessage: { addListener: (l: (message: ToViewMessage) => void) => listeners.push(l) },
    onDisconnect: { addListener: () => undefined },
    disconnect: () => undefined,
  };
  vi.spyOn(browser.runtime, 'connect').mockReturnValue(port as unknown as Browser.runtime.Port);
  render(App);
  await tick();
  const tell = async (...messages: ToViewMessage[]) => {
    for (const message of messages) for (const listener of listeners) listener(message);
    await tick();
  };
  await tell(
    { type: 'snapshot', nodes: [...nodes.values()] },
    { type: 'undo-state', ...history('normal', 'normal redo'), private: history('secret') },
  );
  await vi.waitFor(() => expect(rowOf('x')).not.toBeNull());
  sent.length = 0;
  const undone = () => sent.filter((m) => m.type === 'undo' || m.type === 'redo');
  return { sent, tell, undone };
}

const rowOf = (id: NodeId) =>
  document.querySelector(`.row[data-id="${id}"] [role="treeitem"]`) as HTMLElement;
const press = async (key: string, options: KeyboardEventInit = {}) => {
  await fireEvent.keyDown(document.activeElement ?? document.body, { key, ...options });
  await tick();
};
const ctrlZ = () => press('z', { ctrlKey: true });
const undoButton = () => document.querySelector<HTMLButtonElement>('button.undo')!;
const redoButton = () => document.querySelector<HTMLButtonElement>('button.redo')!;
const marks = () => document.querySelectorAll('.private-mark').length;
const said = () =>
  [...document.querySelectorAll('[role="status"]')].map((one) => one.textContent).join('');

beforeEach(async () => {
  fakeBrowser.reset();
  vi.spyOn(fakeBrowser.runtime, 'getManifest').mockReturnValue({
    manifest_version: 3,
    name: 'Tab-Bat',
    version: '1.0.0',
  });
  vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([] as never);
  vi.spyOn(fakeBrowser.extension, 'isAllowedIncognitoAccess').mockResolvedValue(true as never);
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(undefined);
  await fakeBrowser.storage.local.set({ language: 'en', clickMode: 'double' });
});
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the history in use', () => {
  it('goes by the entry chosen: both buttons have the mark, their tooltip and name say it', async () => {
    const { undone } = await treeView();
    expect(marks()).toBe(0);
    expect(undoButton().title).toBe('Undo (Ctrl+Z)\nnormal');
    await fireEvent.click(rowOf('x'));
    expect(marks()).toBe(2);
    expect(undoButton().title).toBe('Undo in private windows (Ctrl+Z)\nsecret');
    expect(screen.getByRole('button', { name: 'Undo in private windows' })).toBe(undoButton());
    // Nothing to redo there: gray, and the mark stays.
    expect(redoButton().disabled).toBe(true);
    expect(redoButton().title).toBe('Nothing to redo in private windows');
    expect(redoButton().querySelector('.private-mark')).not.toBeNull();
    expect(said()).toContain('Undo and Redo are now for private windows.');
    await fireEvent.click(undoButton());
    expect(undone()).toEqual([{ type: 'undo', area: 'private' }]);
    await fireEvent.click(rowOf('a'));
    expect(marks()).toBe(0);
    expect(said()).toContain('for everything but private windows');
  });

  it('with the keys too, and Esc goes back to the normal one', async () => {
    await treeView();
    await fireEvent.click(rowOf('b'));
    rowOf('b').focus();
    await press('ArrowDown');
    await press('ArrowDown');
    expect(marks()).toBe(2);
    await press('Escape');
    expect(marks()).toBe(0);
  });

  it('the row Ctrl and an arrow go to counts, unless something is selected', async () => {
    await treeView();
    await fireEvent.click(rowOf('x'));
    rowOf('x').focus();
    await press('Escape');
    expect(marks()).toBe(0);
    rowOf('x').focus();
    await press('ArrowDown', { ctrlKey: true });
    expect(document.activeElement).toBe(rowOf('y'));
    expect(marks()).toBe(2);
    // With a selection only the focus goes on: undo still means what is selected.
    await fireEvent.click(rowOf('a'));
    rowOf('x').focus();
    await press('ArrowDown', { ctrlKey: true });
    expect(document.activeElement).toBe(rowOf('y'));
    expect(marks()).toBe(0);
  });

  it('a selection that grows with Shift stays in the private history', async () => {
    const { tell } = await treeView();
    await fireEvent.click(rowOf('x'));
    rowOf('x').focus();
    // Something done elsewhere, in a normal window: the next choice counts again.
    await tell({ type: 'acted', area: 'normal' });
    expect(marks()).toBe(0);
    await press('ArrowDown', { shiftKey: true });
    expect(marks()).toBe(2);
  });

  it('a private entry chosen without private steps: gray, and Ctrl+Z does nothing', async () => {
    const { tell, undone } = await treeView();
    await tell({ type: 'undo-state', ...history('normal') });
    await fireEvent.click(rowOf('x'));
    expect(undoButton().disabled).toBe(true);
    expect(marks()).toBe(2);
    await ctrlZ();
    expect(undone()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Undo history' })).toHaveProperty('disabled', false);
  });

  it('right after an action Ctrl+Z means it, until something else is chosen', async () => {
    const { tell, undone } = await treeView();
    await fireEvent.click(rowOf('x'));
    // A private tab moved to a list: a normal step.
    await tell({ type: 'acted', area: 'normal' });
    expect(marks()).toBe(0);
    await ctrlZ();
    expect(undone()).toEqual([{ type: 'undo' }]);
    await tell({ type: 'acted', area: 'normal' }, { type: 'done' });
    await fireEvent.click(rowOf('y'));
    expect(marks()).toBe(2);
  });

  it('Ctrl+Z before the action is through waits for it, and means it', async () => {
    const { tell, sent, undone } = await treeView();
    await fireEvent.click(rowOf('x'));
    rowOf('x').focus();
    await press('Delete');
    expect(sent.some((m) => m.type !== 'undo')).toBe(true);
    await ctrlZ();
    await ctrlZ();
    expect(undone()).toEqual([]);
    await tell(
      { type: 'undo-state', ...history('moved out'), private: history('secret') },
      { type: 'acted', area: 'normal' },
      { type: 'done' },
    );
    expect(undone()).toEqual([{ type: 'undo' }]);
    // The second one only after the first.
    await tell({ type: 'acted', area: 'normal' }, { type: 'done' });
    expect(undone()).toHaveLength(2);
  });

  it('something else chosen while an action is under way: that counts, not the action', async () => {
    const { tell, undone } = await treeView();
    await fireEvent.click(rowOf('a'));
    rowOf('a').focus();
    await press('Delete');
    await fireEvent.click(rowOf('x'));
    await ctrlZ();
    await tell({ type: 'acted', area: 'normal' }, { type: 'done' });
    expect(marks()).toBe(2);
    expect(undone()).toEqual([{ type: 'undo', area: 'private' }]);
  });

  it('Esc right after an action, or a click on empty space, leaves Ctrl+Z with it', async () => {
    const { tell, undone } = await treeView();
    await fireEvent.click(rowOf('a'));
    rowOf('a').focus();
    // A step of the private windows, done elsewhere in the browser.
    await tell({ type: 'acted', area: 'private' });
    expect(marks()).toBe(2);
    await press('Escape');
    expect(marks()).toBe(2);
    await ctrlZ();
    expect(undone()).toEqual([{ type: 'undo', area: 'private' }]);
    // The next one chosen counts again.
    await fireEvent.click(rowOf('b'));
    expect(marks()).toBe(0);
  });

  it('several quick changes: Ctrl+Z means the last, also when it came after a choice', async () => {
    const { tell, undone } = await treeView();
    await fireEvent.click(rowOf('a'));
    rowOf('a').focus();
    await press('Delete');
    // While that is under way: a private entry, and something done on it that goes to a list.
    await fireEvent.click(rowOf('x'));
    rowOf('x').focus();
    await press('Delete');
    await ctrlZ();
    await tell({ type: 'acted', area: 'private' }, { type: 'done' });
    expect(undone()).toEqual([]);
    await tell({ type: 'acted', area: 'normal' }, { type: 'done' });
    expect(undone()).toEqual([{ type: 'undo' }]);
  });

  it('the first change does not count for a Ctrl+Z after the second, which made no step', async () => {
    const { tell, undone } = await treeView();
    await fireEvent.click(rowOf('a'));
    rowOf('a').focus();
    await press('Delete');
    await fireEvent.click(rowOf('x'));
    rowOf('x').focus();
    await press('Delete');
    await ctrlZ();
    await tell({ type: 'acted', area: 'normal' }, { type: 'done' }, { type: 'done' });
    expect(undone()).toEqual([{ type: 'undo', area: 'private' }]);
  });

  it('Ctrl+Z means what the buttons said when it was pressed, if the change made no step', async () => {
    const { tell, undone } = await treeView();
    await fireEvent.click(rowOf('x'));
    rowOf('x').focus();
    await press('Delete');
    expect(marks()).toBe(2);
    await ctrlZ();
    await fireEvent.click(rowOf('a'));
    await tell({ type: 'done' });
    expect(undone()).toEqual([{ type: 'undo', area: 'private' }]);
  });

  it('a choice after the Ctrl+Z does not change what it means: the action before it', async () => {
    const { tell, undone } = await treeView();
    await fireEvent.click(rowOf('x'));
    rowOf('x').focus();
    await press('Delete');
    await ctrlZ();
    await fireEvent.click(rowOf('y'));
    // The action went into the normal history, though the buttons said private.
    await tell({ type: 'acted', area: 'normal' }, { type: 'done' });
    expect(undone()).toEqual([{ type: 'undo' }]);
  });

  it('a choice between two quick Ctrl+Z counts for the second only', async () => {
    const { tell, undone } = await treeView();
    await fireEvent.click(rowOf('a'));
    rowOf('a').focus();
    await press('Delete');
    await ctrlZ();
    await fireEvent.click(rowOf('x'));
    await ctrlZ();
    await tell({ type: 'acted', area: 'normal' }, { type: 'done' });
    expect(undone()).toEqual([{ type: 'undo' }]);
    await tell({ type: 'acted', area: 'normal' }, { type: 'done' });
    expect(undone()).toEqual([{ type: 'undo' }, { type: 'undo', area: 'private' }]);
    expect(marks()).toBe(2);
  });

  it('the row after a deleted one is not chosen by the user: the history stays', async () => {
    const { tell } = await treeView();
    // The last normal tab: the keyboard goes on with the private window below it.
    await fireEvent.click(rowOf('b'));
    rowOf('b').focus();
    await press('Delete');
    // Not for a moment either, before the background has answered.
    expect(marks()).toBe(0);
    await tell({ type: 'acted', area: 'normal' }, { type: 'done' });
    expect(document.querySelector('.row.selected')?.getAttribute('data-id')).toBe('p');
    expect(marks()).toBe(0);
  });

  it('nothing private left: the normal one, also when a private window opens again', async () => {
    const { tell } = await treeView();
    await fireEvent.click(rowOf('x'));
    const nodes = sample();
    const top = { ...nodes.get('root')!, children: ['w'] };
    await tell(
      { type: 'undo-state', ...history('normal') },
      { type: 'patch', upserts: [top], deletes: ['p', 'x', 'y'] },
    );
    expect(marks()).toBe(0);
    await tell({ type: 'patch', upserts: [...nodes.values()], deletes: [] });
    expect(marks()).toBe(0);
  });
});

describe('the side panel', () => {
  it('of a private window starts with the private history, until the user chooses', async () => {
    await treeView({ panelIn: 'private' });
    await vi.waitFor(() => expect(marks()).toBe(2));
    await fireEvent.click(rowOf('a'));
    expect(marks()).toBe(0);
  });

  it('of a private window that belongs to a private list starts with the normal one', async () => {
    const nodes = new Map(sample());
    // The window the side panel is in is one of the list, another private one is open.
    nodes.set('w', { ...nodes.get('w'), listId: listId('vault'), chromeWindowId: 9 } as WindowNode);
    nodes.set('p', { ...nodes.get('p'), chromeWindowId: 7 } as WindowNode);
    await treeView({ panelIn: 'private', nodes });
    await new Promise((done) => setTimeout(done, 20));
    expect(marks()).toBe(0);
  });

  it('of a normal window starts with the normal one', async () => {
    await treeView({ panelIn: 'normal' });
    await new Promise((done) => setTimeout(done, 20));
    expect(marks()).toBe(0);
  });
});
