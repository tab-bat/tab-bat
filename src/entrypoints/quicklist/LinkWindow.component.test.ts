/**
 * Tab-Bat's small window for "Add link to ›": the question before a link of a page kept
 * private goes into a normal list starts on "Cancel", so that a key still held or typed for
 * the page a moment before does not answer it.
 */
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import { TestTree } from '@/lib/tree/test-tree';
import { PRIVATE_LIST } from '@/lib/tree/types';
import LinkWindow from './LinkWindow.svelte';

const TOKEN = 'link-test-token';

/** The small window behind a fake background that sent a tree with one window. */
async function linkWindow() {
  const listeners: ((message: ToViewMessage) => void)[] = [];
  const disconnects: (() => void)[] = [];
  const sent: FromViewMessage[] = [];
  const port = {
    name: 'tree-view',
    postMessage: (message: FromViewMessage) => sent.push(message),
    onMessage: { addListener: (l: (message: ToViewMessage) => void) => listeners.push(l) },
    onDisconnect: { addListener: (l: () => void) => disconnects.push(l) },
    disconnect: () => undefined,
  };
  vi.spyOn(browser.runtime, 'connect').mockReturnValue(port as unknown as Browser.runtime.Port);
  render(LinkWindow, { token: TOKEN });
  await tick();
  const tell = (message: ToViewMessage) => {
    for (const listener of listeners) listener(message);
  };
  const tree = new TestTree();
  tree.window('w', { name: 'Office' });
  tree.window('p', { name: 'Private', chromeWindowId: 7, listId: PRIVATE_LIST });
  tree.tab('pt', 'p', { chromeTabId: 71 });
  tell({ type: 'snapshot', nodes: [...tree.nodes.values()] });
  await vi.waitFor(() => expect(sent).toContainEqual({ type: 'link-ask', token: TOKEN }));
  /** The background stops: the connection ends. */
  const disconnect = () => {
    for (const listener of disconnects.splice(0)) listener();
  };
  return { sent, tell, disconnect };
}

beforeEach(async () => {
  fakeBrowser.reset();
  vi.spyOn(window, 'close').mockImplementation(() => undefined);
  await fakeBrowser.storage.local.set({ language: 'en' });
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('the question before a private page’s link goes into a normal list', () => {
  it('opens with the focus on "Cancel"; that sends link-cancel, not link-add', async () => {
    const { sent, tell } = await linkWindow();
    tell({
      type: 'link',
      token: TOKEN,
      link: {
        url: 'https://news.example/story',
        title: 'A story',
        fromPrivate: {},
        ask: { targetId: 'w', label: 'Office' },
      },
    });
    await vi.waitFor(() => expect(document.querySelector('dialog[open]')).not.toBe(null));
    await vi.waitFor(() =>
      expect((document.activeElement as HTMLElement | null)?.textContent?.trim()).toBe('Cancel'),
    );
    await fireEvent.click(document.activeElement as HTMLElement);
    await tick();
    expect(sent.filter((m) => m.type === 'link-add')).toEqual([]);
    expect(sent).toContainEqual({ type: 'link-cancel', token: TOKEN });
  });
});

describe('the small window when the background stops', () => {
  it('says at once that the link no longer waits, and offers no target to pick', async () => {
    const { tell, disconnect } = await linkWindow();
    tell({
      type: 'link',
      token: TOKEN,
      link: { url: 'https://news.example/story', title: 'A story' },
    });
    await vi.waitFor(() =>
      expect(document.querySelector('h1')?.textContent).toBe('Where should the link go?'),
    );
    disconnect();
    await tick();
    expect(document.querySelector('.message')?.textContent?.trim()).toBe(
      'This link is no longer waiting. Right-click it again in the page.',
    );
    expect(document.querySelector('h1')).toBe(null);
    expect(document.querySelector('.actions button')?.textContent?.trim()).toBe('Close');
  });
});
