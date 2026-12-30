/**
 * The ways out of a private list other than a move or copy ask as those do, in the whole tree
 * view: a paste of what Ctrl+C copied out of a private list or the private windows (the view
 * remembers that copy in memory only), and an undo or redo that would take entries out of a
 * private list (the background says which in `undo-state`).
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import { privateLeaveNoAskSetting } from '@/lib/settings';
import type { ListInfo } from '@/lib/tree/lists';
import { listId, TestTree } from '@/lib/tree/test-tree';
import { MAIN_LIST, PRIVATE_LIST, type NodeId } from '@/lib/tree/types';
import { connectedView } from '@/test/view';
import App from './App.svelte';

const VAULT = listId('vault');
const DIARY = listId('diary');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: '' },
  { id: VAULT, name: 'Vault', private: true },
  { id: DIARY, name: 'Diary', private: true },
];

/** My list: w1 (a); Vault: v (h); Diary: d (i); private windows: p (e). */
function sample() {
  const tree = new TestTree();
  tree.window('w1');
  tree.tab('a', 'w1', { url: 'https://example.com/a' });
  tree.window('v', { listId: VAULT });
  tree.tab('h', 'v', { url: 'https://example.com/h' });
  tree.window('d', { listId: DIARY });
  tree.tab('i', 'd', { url: 'https://example.com/i' });
  tree.window('p', { listId: PRIVATE_LIST, chromeWindowId: 9 });
  tree.tab('e', 'p', { chromeTabId: 9, url: 'https://example.com/e' });
  return tree.nodes;
}

/** The clipboard: what was written last. */
let clipboardText = '';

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
  const tell = (message: ToViewMessage) => {
    for (const listener of listeners) listener(message);
  };
  tell({ type: 'snapshot', nodes: [...sample().values()] });
  await vi.waitFor(() => expect(document.querySelector('[data-list-head="vault"]')).not.toBe(null));
  sent.length = 0;
  return { sent, tell };
}

const rowOf = (id: NodeId) =>
  document.querySelector(`.row[data-id="${id}"] [role="treeitem"]`) as HTMLElement;
const dialogTitle = () => document.querySelector('#confirmacross-title')?.textContent?.trim();
const button = (name: string) =>
  [...document.querySelectorAll('dialog[open] button')].find(
    (b) => b.textContent?.trim() === name,
  ) as HTMLElement;

/** Ctrl+C on a row: copies it as Markdown. */
async function copyRow(id: NodeId) {
  await fireEvent.click(rowOf(id));
  rowOf(id).dispatchEvent(
    new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }),
  );
  await vi.waitFor(() => expect(clipboardText).not.toBe(''));
}

/** Ctrl+V on a row with `text` on the clipboard, as the browser sends it. */
async function pasteOn(id: NodeId, text: string) {
  await fireEvent.click(rowOf(id));
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } });
  rowOf(id).dispatchEvent(event);
  await tick();
}

const pastes = (sent: FromViewMessage[]) => sent.filter((m) => m.type === 'paste');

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
  clipboardText = '';
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (text: string) => {
        clipboardText = text;
        return Promise.resolve();
      },
    },
  });
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('a paste of what was copied out of a private list', () => {
  it('into a normal list asks first; cancelled, nothing is pasted', async () => {
    const { sent } = await treeView();
    await copyRow('h');
    await pasteOn('a', clipboardText);
    expect(dialogTitle()).toBe('Paste out of a private list?');
    expect(document.body.textContent).toContain('“Vault”');
    await fireEvent.click(button('Cancel'));
    expect(pastes(sent)).toEqual([]);
  });

  it('pasted with the yes; "do not ask again" ends the question', async () => {
    const { sent } = await treeView();
    await copyRow('h');
    await pasteOn('a', clipboardText);
    const box = document.querySelector<HTMLInputElement>('dialog[open] input[type="checkbox"]')!;
    await fireEvent.click(box);
    await fireEvent.click(button('Paste'));
    expect(pastes(sent)).toHaveLength(1);
    expect(pastes(sent)[0]).toMatchObject({ rowId: 'a' });
    expect(await privateLeaveNoAskSetting.getValue()).toBe(true);
  });

  it('out of the private windows, with the line ends the clipboard of Windows gives back', async () => {
    const { sent } = await treeView();
    await copyRow('e');
    await pasteOn('a', clipboardText.replace(/\n/g, '\r\n'));
    expect(dialogTitle()).toBe('Paste out of a private list?');
    expect(document.body.textContent).toContain('leave the private windows');
    expect(pastes(sent)).toEqual([]);
  });

  it('into another private list it asks too, as a copy there does', async () => {
    await treeView();
    await copyRow('h');
    await pasteOn('i', clipboardText);
    expect(dialogTitle()).toBe('Paste out of a private list?');
  });

  it('no question: into the same list, into the private windows, or for text copied elsewhere', async () => {
    const { sent } = await treeView();
    await copyRow('h');
    await pasteOn('h', clipboardText);
    await pasteOn('e', clipboardText);
    await pasteOn('a', '- [Elsewhere](https://example.com/elsewhere)');
    expect(dialogTitle()).toBeUndefined();
    expect(pastes(sent)).toHaveLength(3);
  });

  it('"Copy address" in the context menu: out of a private list asks, of a normal tab forgets', async () => {
    const { sent } = await treeView();
    const copyAddressOf = async (id: NodeId) => {
      clipboardText = '';
      await fireEvent.contextMenu(document.querySelector(`.row[data-id="${id}"]`)!);
      await fireEvent.click(screen.getByRole('menuitem', { name: /Copy address/ }));
      await vi.waitFor(() => expect(clipboardText).not.toBe(''));
    };
    await copyAddressOf('h');
    expect(clipboardText).toBe('https://example.com/h');
    const secret = clipboardText;
    await pasteOn('a', secret);
    expect(dialogTitle()).toBe('Paste out of a private list?');
    await fireEvent.click(button('Cancel'));
    expect(pastes(sent)).toEqual([]);

    await copyAddressOf('a');
    await pasteOn('a', secret);
    expect(dialogTitle()).toBeUndefined();
    expect(pastes(sent)).toHaveLength(1);
  });

  it('a copy out of a normal list forgets the private one', async () => {
    const { sent } = await treeView();
    await copyRow('h');
    const secret = clipboardText;
    clipboardText = '';
    await copyRow('a');
    await pasteOn('a', secret);
    expect(dialogTitle()).toBeUndefined();
    expect(pastes(sent)).toHaveLength(1);
  });
});

describe('undo and redo that take entries out of a private list', () => {
  it('ask first; cancelled, nothing is sent; with the yes, sent with leave', async () => {
    const { sent, tell } = await treeView();
    tell({
      type: 'undo-state',
      undo: [{ id: 'm', label: 'Move', at: 0, leaves: [VAULT] }],
      redo: [],
    });
    await tick();
    const undo = document.querySelector<HTMLButtonElement>('button[aria-label^="Undo"]')!;
    await fireEvent.click(undo);
    expect(dialogTitle()).toBe('Undo and leave a private list?');
    expect(document.body.textContent).toContain('“Vault”');
    await fireEvent.click(button('Cancel'));
    expect(sent.filter((m) => m.type === 'undo')).toEqual([]);
    await fireEvent.click(undo);
    await fireEvent.click(button('Undo'));
    expect(sent.filter((m) => m.type === 'undo')).toEqual([
      { type: 'undo', leave: [VAULT], through: 'm' },
    ]);
  });

  it('the yes names the lists asked about, also when another step came meanwhile', async () => {
    const { sent, tell } = await treeView();
    tell({
      type: 'undo-state',
      undo: [{ id: 'm', label: 'Move', at: 0, leaves: [VAULT] }],
      redo: [],
    });
    await tick();
    const undo = document.querySelector<HTMLButtonElement>('button[aria-label^="Undo"]')!;
    await fireEvent.click(undo);
    tell({
      type: 'undo-state',
      undo: [{ id: 'newer', label: 'Move', at: 0, leaves: [PRIVATE_LIST] }],
      redo: [],
    });
    await tick();
    await fireEvent.click(button('Undo'));
    expect(sent.filter((m) => m.type === 'undo')).toEqual([
      { type: 'undo', leave: [VAULT], through: 'm' },
    ]);
  });

  it('with "do not ask again": sent with leave, without the question', async () => {
    await privateLeaveNoAskSetting.setValue(true);
    const { sent, tell } = await treeView();
    tell({
      type: 'undo-state',
      undo: [{ id: 'm', label: 'Move', at: 0, leaves: [VAULT] }],
      redo: [],
    });
    await tick();
    const undo = document.querySelector<HTMLButtonElement>('button[aria-label^="Undo"]')!;
    await vi.waitFor(async () => {
      await fireEvent.click(undo);
      expect(sent.filter((m) => m.type === 'undo')).not.toEqual([]);
    });
    expect(dialogTitle()).toBeUndefined();
    expect(sent.filter((m) => m.type === 'undo')).toEqual([{ type: 'undo', leave: [VAULT] }]);
  });

  it('no question when undo leaves no private list; redo asks for its own', async () => {
    const { sent, tell } = await treeView();
    tell({
      type: 'undo-state',
      undo: [{ id: 'm', label: 'Move', at: 0 }],
      redo: [{ id: 'm', label: 'Move', at: 0, leaves: [PRIVATE_LIST] }],
    });
    await tick();
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }),
    );
    await tick();
    expect(dialogTitle()).toBeUndefined();
    expect(sent.filter((m) => m.type === 'undo')).toEqual([{ type: 'undo' }]);
    // The background is through with it: only then it is known which history is next.
    tell({ type: 'done' });
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true, cancelable: true }),
    );
    await tick();
    expect(dialogTitle()).toBe('Redo and leave a private list?');
    expect(document.body.textContent).toContain('leave the private windows');
  });
});

describe('the other ways to copy, and the question switched off', () => {
  /** The view's client behind a fake background, the lists known, a row in focus. */
  function client(focus: NodeId) {
    const view = connectedView(sample());
    view.client.lists = LISTS;
    view.client.focusId = focus;
    return view;
  }

  it('"Copy with structure" out of a private list: its paste asks, and pastes after the yes', async () => {
    const { client: view, sent } = client('a');
    await view.copyAsCode(['v']);
    expect(view.paste(clipboardText)).toBe(true);
    expect(view.confirmAcross).toMatchObject({ verb: 'paste', leaving: ['Vault'], copy: true });
    expect(pastes(sent)).toEqual([]);
    view.confirmAcross!.run();
    await vi.waitFor(() => expect(pastes(sent)).toHaveLength(1));
    expect(pastes(sent)[0]).toMatchObject({ rowId: 'a' });
  });

  it('"Copy addresses" out of the private windows: its paste asks', async () => {
    const { client: view } = client('a');
    await view.copyAddresses(['p']);
    expect(clipboardText).toBe('https://example.com/e');
    view.paste(clipboardText);
    expect(view.confirmAcross).toMatchObject({ verb: 'paste', leavingPrivateWindows: true });
  });

  it('with "do not ask again", a paste out of a private list goes without it', async () => {
    await privateLeaveNoAskSetting.setValue(true);
    const { client: view, sent } = client('a');
    view.watchLists();
    await view.copyTree(['v']);
    // Once the view has read the setting, the paste goes without the question.
    await vi.waitFor(() => {
      view.confirmAcross = undefined;
      view.paste(clipboardText);
      expect(view.confirmAcross).toBeUndefined();
    });
    expect(pastes(sent).length).toBeGreaterThan(0);
  });

  it('nothing to undo or redo: nothing is sent', () => {
    const { client: view, sent } = client('a');
    view.takeBack('undo');
    view.takeBack('redo');
    expect(sent).toEqual([]);
  });
});
