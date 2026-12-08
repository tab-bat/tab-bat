/**
 * Entries moved with Ctrl+X go into a list through its head, as dropping them there does:
 * a click on the head or Ctrl+V with the head focused. The only way into an empty list,
 * which has no rows to place them next to; out of a private list it asks as the other ways do.
 */
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import type { ListInfo } from '@/lib/tree/lists';
import { listId, TestTree } from '@/lib/tree/test-tree';
import { MAIN_LIST, type NodeId } from '@/lib/tree/types';
import App from './App.svelte';

const WORK = listId('work');
const VAULT = listId('vault');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: '' },
  { id: WORK, name: 'Work' },
  { id: VAULT, name: 'Vault', private: true },
];

/** My list: w1 (a); Work: empty; Vault: v (h). */
function sample() {
  const tree = new TestTree();
  tree.window('w1');
  tree.tab('a', 'w1', { url: 'https://example.com/a' });
  tree.window('v', { listId: VAULT });
  tree.tab('h', 'v', { url: 'https://example.com/h' });
  return tree.nodes;
}

/** The tree view behind a fake background that sent the sample tree. */
async function treeView() {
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
  for (const listener of listeners) listener({ type: 'snapshot', nodes: [...sample().values()] });
  await vi.waitFor(() => expect(document.querySelector('[data-list-head="work"]')).not.toBe(null));
  sent.length = 0;
  return { sent };
}

const rowOf = (id: NodeId) =>
  document.querySelector(`.row[data-id="${id}"] [role="treeitem"]`) as HTMLElement;
const workHead = () =>
  document.querySelector('[data-list-head="work"] button.list-toggle') as HTMLButtonElement;
const dialogTitle = () => document.querySelector('#confirmacross-title')?.textContent?.trim();
const moves = (sent: FromViewMessage[]) => sent.filter((m) => m.type === 'move-to-list');

/** Ctrl+X on a row: its entries are on the move. */
async function cut(id: NodeId) {
  await fireEvent.click(rowOf(id));
  rowOf(id).dispatchEvent(
    new KeyboardEvent('keydown', { key: 'x', ctrlKey: true, bubbles: true, cancelable: true }),
  );
  await tick();
}

/** Ctrl+V with the focus on an element, as the browser sends it. */
async function pasteOn(element: HTMLElement) {
  element.focus();
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => '' } });
  element.dispatchEvent(event);
  await tick();
  return event;
}

/** Ctrl+V of a text with the focus on an element. */
async function pasteText(element: HTMLElement, text: string) {
  element.focus();
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } });
  element.dispatchEvent(event);
  await tick();
  return event;
}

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
  await fakeBrowser.storage.local.set({ lists: LISTS, language: 'en' });
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('entries cut with Ctrl+X go into a list through its head', () => {
  it('Ctrl+V on the head of an empty list moves them to its end', async () => {
    const { sent } = await treeView();
    await cut('w1');
    const event = await pasteOn(workHead());
    expect(event.defaultPrevented).toBe(true);
    expect(moves(sent)).toEqual([{ type: 'move-to-list', nodeIds: ['w1'], listId: WORK }]);
    // The move is over: nothing is marked as on the move any more.
    expect(document.querySelector('.row.dragging')).toBe(null);
  });

  it('a click on the head places them there instead of folding the list', async () => {
    const { sent } = await treeView();
    await cut('w1');
    await fireEvent.pointerMove(workHead());
    expect(workHead().closest('.list-head')!.classList.contains('drop')).toBe(true);
    await fireEvent.click(workHead());
    expect(moves(sent)).toEqual([{ type: 'move-to-list', nodeIds: ['w1'], listId: WORK }]);
    expect(workHead().getAttribute('aria-expanded')).toBe('true');
    expect(workHead().closest('.list-head')!.classList.contains('drop')).toBe(false);
    // Afterwards the head folds the list again.
    await fireEvent.click(workHead());
    expect(workHead().getAttribute('aria-expanded')).toBe('false');
    expect(moves(sent)).toHaveLength(1);
  });

  it('out of a private list it asks first, as dropping there does', async () => {
    const { sent } = await treeView();
    await cut('v');
    await pasteOn(workHead());
    expect(dialogTitle()).toBe('Move out of a private list?');
    expect(moves(sent)).toEqual([]);
    const yes = [...document.querySelectorAll('dialog[open] button')].find(
      (b) => b.textContent?.trim() === 'Move',
    ) as HTMLElement;
    await fireEvent.click(yes);
    await vi.waitFor(() =>
      expect(moves(sent)).toEqual([
        { type: 'move-to-list', nodeIds: ['v'], listId: WORK, leave: true },
      ]),
    );
  });

  it('without entries on the move, the head folds and a paste there is not a move', async () => {
    const { sent } = await treeView();
    await fireEvent.click(workHead());
    expect(workHead().getAttribute('aria-expanded')).toBe('false');
    await pasteOn(workHead());
    expect(moves(sent)).toEqual([]);
  });
});

describe("the lists' heads by keyboard", () => {
  /** A key pressed on an element, as the browser sends it. */
  async function keyOn(element: HTMLElement, key: string) {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await tick();
    // The focus moves in a microtask.
    await Promise.resolve();
    await tick();
  }
  const vaultHead = () =>
    document.querySelector('[data-list-head="vault"] button.list-toggle') as HTMLButtonElement;

  it('↓ from the last row stops on the head of the empty list, then goes on to the next', async () => {
    await treeView();
    await fireEvent.click(rowOf('a'));
    await keyOn(rowOf('a'), 'ArrowDown');
    expect(document.activeElement).toBe(workHead());
    // A button that says whether its list is open.
    expect(workHead().getAttribute('aria-expanded')).toBe('true');
    await keyOn(workHead(), 'ArrowDown');
    expect(document.activeElement).toBe(vaultHead());
    await keyOn(vaultHead(), 'ArrowDown');
    expect(document.activeElement).toBe(rowOf('v'));
    await keyOn(rowOf('v'), 'ArrowUp');
    await keyOn(vaultHead(), 'ArrowUp');
    await keyOn(workHead(), 'ArrowUp');
    expect(document.activeElement).toBe(rowOf('a'));
  });

  it('← on a head folds its list, → unfolds it', async () => {
    await treeView();
    await keyOn(vaultHead(), 'ArrowLeft');
    expect(vaultHead().getAttribute('aria-expanded')).toBe('false');
    expect(rowOf('v')).toBe(null);
    await keyOn(vaultHead(), 'ArrowRight');
    expect(vaultHead().getAttribute('aria-expanded')).toBe('true');
  });

  it('a pasted text with a head focused goes to the end of that list', async () => {
    const { sent } = await treeView();
    const event = await pasteText(workHead(), 'https://example.com/new');
    expect(event.defaultPrevented).toBe(true);
    expect(sent.filter((m) => m.type === 'paste')).toEqual([
      {
        type: 'paste',
        items: [expect.objectContaining({ kind: 'tab', url: 'https://example.com/new' })],
        listId: WORK,
      },
    ]);
  });

  it('a tab cut with Ctrl+X and pasted on a head is moved into that list', async () => {
    const { sent } = await treeView();
    await cut('a');
    await pasteOn(workHead());
    expect(moves(sent)).toEqual([{ type: 'move-to-list', nodeIds: ['a'], listId: WORK }]);
  });
});
