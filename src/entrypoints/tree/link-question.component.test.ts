/**
 * The question from the browser's menus ("Add link to", "Add this page to", "Move this tab to"
 * on a page kept private) asked in the open Tab-Bat window instead of Tab-Bat's small window:
 * the same question as a dialog, named for screen readers, the focus on "Cancel"; Esc and
 * "Cancel" are a no; one question at a time, in the order they came.
 */
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { FromViewMessage, LinkWaiting, ToViewMessage } from '@/lib/messages';
import { TestTree } from '@/lib/tree/test-tree';
import { PRIVATE_LIST } from '@/lib/tree/types';
import App from './App.svelte';

/** The Tab-Bat window behind a fake background: Office (w), a private window (p, tab pt). */
async function treeView() {
  const sent: FromViewMessage[] = [];
  /** The listeners of the connection now; a new one replaces them. */
  let listeners: ((message: ToViewMessage) => void)[] = [];
  let ended: (() => void)[] = [];
  vi.spyOn(browser.runtime, 'connect').mockImplementation(() => {
    listeners = [];
    ended = [];
    return {
      name: 'tree-view',
      postMessage: (message: FromViewMessage) => sent.push(message),
      onMessage: { addListener: (l: (message: ToViewMessage) => void) => listeners.push(l) },
      onDisconnect: { addListener: (l: () => void) => ended.push(l) },
      disconnect: () => undefined,
    } as unknown as Browser.runtime.Port;
  });
  render(App);
  await tick();
  const tell = (message: ToViewMessage) => {
    for (const listener of listeners) listener(message);
  };
  /** The background goes away; the view connects again a moment later. */
  const disconnect = () => {
    for (const listener of ended) listener();
  };
  const tree = new TestTree();
  tree.window('w', { name: 'Office' });
  tree.tab('wt', 'w', { url: 'https://example.com/w' });
  tree.window('p', { name: 'Private', chromeWindowId: 7, listId: PRIVATE_LIST });
  tree.tab('pt', 'p', { chromeTabId: 71, url: 'https://example.com/71' });
  tell({ type: 'snapshot', nodes: [...tree.nodes.values()] });
  await vi.waitFor(() => expect(document.querySelector('.row[data-id="w"]')).not.toBe(null));
  sent.length = 0;
  return { sent, tell, disconnect, nodes: [...tree.nodes.values()] };
}

const LINK: LinkWaiting = {
  url: 'https://news.example/story',
  title: 'A story',
  fromPrivate: {},
  ask: { targetId: 'w', label: 'Office' },
};

const linkMessages = (sent: FromViewMessage[]) => sent.filter((m) => m.type.startsWith('link-'));
const openDialog = () => document.querySelector<HTMLDialogElement>('dialog[open]');
const focused = () => (document.activeElement as HTMLElement | null)?.textContent?.trim();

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
  await fakeBrowser.storage.local.set({ language: 'en' });
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('the question from the browser’s menu in the Tab-Bat window', () => {
  it('asks as the small window does, naming the link; the yes sends the add', async () => {
    const { sent, tell } = await treeView();
    tell({ type: 'link-question', token: 'one', menu: 'link' });
    await vi.waitFor(() => expect(sent).toEqual([{ type: 'link-ask', token: 'one' }]));
    tell({ type: 'link', token: 'one', link: LINK });
    await vi.waitFor(() => expect(openDialog()).not.toBe(null));
    const dialog = openDialog()!;
    // Named for screen readers by its title, described by what it is about.
    const title = document.getElementById(dialog.getAttribute('aria-labelledby')!);
    expect(title?.textContent).toBe('Add a link from a private window?');
    const described = dialog
      .getAttribute('aria-describedby')!
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent);
    expect(described[0]).toBe('A story');
    expect(described[1]).toContain('It goes to “Office”.');
    await vi.waitFor(() => expect(focused()).toBe('Cancel'));
    await fireEvent.click(dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!);
    await tick();
    expect(linkMessages(sent)).toEqual([
      { type: 'link-ask', token: 'one' },
      { type: 'link-add', token: 'one', targetId: 'w', leave: true },
    ]);
  });

  it('Esc is a no: nothing is added', async () => {
    const { sent, tell } = await treeView();
    tell({ type: 'link-question', token: 'one', menu: 'page' });
    await vi.waitFor(() => expect(sent).toContainEqual({ type: 'link-ask', token: 'one' }));
    tell({ type: 'link', token: 'one', link: { ...LINK, title: 'An item' } });
    await vi.waitFor(() => expect(openDialog()).not.toBe(null));
    expect(openDialog()!.textContent).toContain('Add a page from a private window?');
    await fireEvent(openDialog()!, new Event('cancel', { cancelable: true }));
    await tick();
    expect(linkMessages(sent)).toEqual([
      { type: 'link-ask', token: 'one' },
      { type: 'link-cancel', token: 'one' },
    ]);
  });

  it('one question at a time, in the order they came', async () => {
    const { sent, tell } = await treeView();
    tell({ type: 'link-question', token: 'one', menu: 'link' });
    tell({ type: 'link-question', token: 'two', menu: 'link' });
    await vi.waitFor(() => expect(sent).toContainEqual({ type: 'link-ask', token: 'one' }));
    tell({ type: 'link', token: 'one', link: LINK });
    await vi.waitFor(() => expect(openDialog()).not.toBe(null));
    expect(linkMessages(sent)).toEqual([{ type: 'link-ask', token: 'one' }]);
    // "Cancel": the first is a no, then the second is asked about.
    await vi.waitFor(() => expect(focused()).toBe('Cancel'));
    await fireEvent.click(document.activeElement as HTMLElement);
    await vi.waitFor(() => expect(sent).toContainEqual({ type: 'link-ask', token: 'two' }));
    expect(linkMessages(sent)).toEqual([
      { type: 'link-ask', token: 'one' },
      { type: 'link-cancel', token: 'one' },
      { type: 'link-ask', token: 'two' },
    ]);
    tell({ type: 'link', token: 'two', link: LINK });
    await vi.waitFor(() => expect(openDialog()).not.toBe(null));
    await fireEvent.click(openDialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!);
    await tick();
    expect(sent.at(-1)).toEqual({ type: 'link-add', token: 'two', targetId: 'w', leave: true });
    // Added: done, nothing more asked.
    tell({ type: 'link', token: 'two', added: true });
    await tick();
    expect(openDialog()).toBe(null);
  });

  it('what no longer waits is said, and the next question comes', async () => {
    const { sent, tell } = await treeView();
    tell({ type: 'link-question', token: 'one', menu: 'move' });
    tell({ type: 'link-question', token: 'two', menu: 'link' });
    await vi.waitFor(() => expect(sent).toContainEqual({ type: 'link-ask', token: 'one' }));
    tell({ type: 'link', token: 'one' });
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('This tab is no longer waiting.'),
    );
    await vi.waitFor(() => expect(sent).toContainEqual({ type: 'link-ask', token: 'two' }));
    expect(sent.filter((m) => m.type === 'link-cancel')).toEqual([]);
  });

  it('a tab to move: the tree’s question, always asked, naming the tab', async () => {
    const { sent, tell } = await treeView();
    tell({ type: 'link-question', token: 'one', menu: 'move' });
    await vi.waitFor(() => expect(sent).toContainEqual({ type: 'link-ask', token: 'one' }));
    tell({
      type: 'link',
      token: 'one',
      link: {
        url: 'https://example.com/71',
        title: 'A tab',
        nodeId: 'pt',
        fromPrivate: {},
        ask: LINK.ask!,
      },
    });
    await vi.waitFor(() => expect(openDialog()).not.toBe(null));
    const dialog = openDialog()!;
    expect(dialog.querySelector('h2')?.textContent).toBe('Move out of private windows?');
    const described = dialog
      .getAttribute('aria-describedby')!
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent?.trim());
    expect(described[0]).toBe('A tab');
    expect(described[1]).toMatch(/\S/);
    expect(dialog.querySelector('input[type="checkbox"]')).toBe(null);
    await vi.waitFor(() => expect(focused()).toBe('Cancel'));
    await fireEvent.click(document.activeElement as HTMLElement);
    await tick();
    expect(linkMessages(sent)).toEqual([
      { type: 'link-ask', token: 'one' },
      { type: 'link-cancel', token: 'one' },
    ]);
  });

  it('a tab to move: the yes sends what dropping it there agrees to', async () => {
    const { sent, tell } = await treeView();
    tell({ type: 'link-question', token: 'one', menu: 'move' });
    await vi.waitFor(() => expect(sent).toContainEqual({ type: 'link-ask', token: 'one' }));
    tell({
      type: 'link',
      token: 'one',
      link: {
        url: 'https://example.com/71',
        title: 'A tab',
        nodeId: 'pt',
        fromPrivate: {},
        ask: LINK.ask!,
      },
    });
    await vi.waitFor(() => expect(openDialog()).not.toBe(null));
    await fireEvent.click(openDialog()!.querySelector<HTMLButtonElement>('.btn-primary')!);
    await tick();
    expect(sent.at(-1)).toEqual({
      type: 'link-add',
      token: 'one',
      targetId: 'w',
      confirmed: true,
      reopen: true,
      leave: true,
    });
    expect(sent.filter((m) => m.type === 'link-cancel')).toEqual([]);
  });

  it('a new connection ends the questions of the old one, so that the next ones come', async () => {
    const { sent, tell, disconnect, nodes } = await treeView();
    tell({ type: 'link-question', token: 'one', menu: 'link' });
    tell({ type: 'link-question', token: 'two', menu: 'link' });
    await vi.waitFor(() => expect(sent).toContainEqual({ type: 'link-ask', token: 'one' }));
    tell({ type: 'link', token: 'one', link: LINK });
    await vi.waitFor(() => expect(openDialog()).not.toBe(null));
    // The background forgets them when the connection ends (or starts anew).
    disconnect();
    await vi.waitFor(() => expect(browser.runtime.connect).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    tell({ type: 'snapshot', nodes });
    await vi.waitFor(() => expect(openDialog()).toBe(null));
    expect(document.body.textContent).toContain('This link is no longer waiting.');
    // Asked about neither again; no answer for the first.
    expect(linkMessages(sent)).toEqual([{ type: 'link-ask', token: 'one' }]);
    // A question of the new connection is asked.
    tell({ type: 'link-question', token: 'three', menu: 'link' });
    await vi.waitFor(() => expect(sent).toContainEqual({ type: 'link-ask', token: 'three' }));
  });

  it('a link-ask lost while the connection was down does not hold up the next', async () => {
    const { sent, tell, disconnect, nodes } = await treeView();
    disconnect();
    // Came just before: its link-ask goes nowhere.
    tell({ type: 'link-question', token: 'lost', menu: 'page' });
    await vi.waitFor(() => expect(browser.runtime.connect).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    tell({ type: 'snapshot', nodes });
    tell({ type: 'link-question', token: 'next', menu: 'link' });
    await vi.waitFor(() => expect(sent).toContainEqual({ type: 'link-ask', token: 'next' }));
    expect(document.body.textContent).toContain('This page is no longer waiting.');
  });
});
