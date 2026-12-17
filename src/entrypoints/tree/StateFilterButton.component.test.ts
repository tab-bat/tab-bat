/**
 * The state filter next to the search: a menu button that shows only open, saved or favorite
 * entries. Its name says the filter that is on, each change is said in a status, the menu
 * works with the keyboard, and in the whole view Esc in the search and its ✕ clear the
 * filter together with the search. Nothing of it is stored.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import type { ToViewMessage } from '@/lib/messages';
import { TestTree } from '@/lib/tree/test-tree';
import type { NodeId } from '@/lib/tree/types';
import { connectedView } from '@/test/view';
import App from './App.svelte';
import StateFilterButton from './StateFilterButton.svelte';
import { TreeClient } from './tree-client.svelte';

/** An open window with an open and a saved tab; a saved favorite window; a saved window. */
function sample() {
  const tree = new TestTree();
  tree.window('open', { chromeWindowId: 1 });
  tree.tab('live', 'open', { chromeTabId: 11, title: 'Live' });
  tree.tab('kept', 'open', { title: 'Kept' });
  tree.window('fav', { name: 'Fav', favoriteAt: 1 });
  tree.tab('fav-tab', 'fav', { title: 'Fav tab' });
  tree.window('plain', { name: 'Plain' });
  tree.tab('plain-tab', 'plain', { title: 'Plain tab' });
  return tree.nodes;
}

const menuButton = () => screen.getByRole('button', { name: /^Filter by state/ });

describe('the state filter button', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    localStorage.clear();
  });

  function show() {
    const view = connectedView(sample());
    render(StateFilterButton, { client: view.client });
    return { ...view, status: screen.getByRole('status') };
  }

  it('starts with all entries, off and silent', () => {
    const { client, status } = show();
    expect(client.stateFilter).toBe('all');
    expect(client.filter).toBeUndefined();
    expect(menuButton().getAttribute('aria-label')).toBe('Filter by state');
    expect(menuButton().getAttribute('aria-haspopup')).toBe('menu');
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(menuButton().classList.contains('on')).toBe(false);
    expect(status.textContent).toBe('');
  });

  it('offers the states as a choice of one, and filters by the one chosen', async () => {
    const { client, status, sent } = show();
    await fireEvent.click(menuButton());
    const items = screen.getAllByRole('menuitemradio');
    expect(items.map((item) => item.textContent?.replace('●', '').trim())).toEqual([
      'All entries',
      'Only open',
      'Only saved',
      'Only favorites',
    ]);
    expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
      'false',
    ]);

    await fireEvent.click(screen.getByRole('menuitemradio', { name: /Only favorites/ }));
    expect(client.stateFilter).toBe('favorites');
    expect([...client.filter!.hits]).toEqual(['fav']);
    expect(screen.queryByRole('menu')).toBeNull();
    await tick();
    expect(menuButton().getAttribute('aria-label')).toBe('Filter by state: Only favorites');
    expect(menuButton().classList.contains('on')).toBe(true);
    expect(status.textContent).toBe('Only favorites show');
    // A view's own choice: nothing goes to the background.
    expect(sent).toEqual([]);

    await fireEvent.click(menuButton());
    await fireEvent.click(screen.getByRole('menuitemradio', { name: /All entries/ }));
    expect(client.filter).toBeUndefined();
    await tick();
    expect(status.textContent).toBe('All entries show again');
    expect(menuButton().classList.contains('on')).toBe(false);
  });

  it('works with the keyboard: the menu takes the focus, arrows move, Esc closes', async () => {
    const { client } = show();
    menuButton().focus();
    await fireEvent.click(menuButton());
    await tick();
    await Promise.resolve();
    expect(document.activeElement?.textContent).toContain('All entries');
    const menu = screen.getByRole('menu');
    await fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toContain('Only open');
    await fireEvent.click(document.activeElement!);
    expect(client.stateFilter).toBe('open');

    await fireEvent.click(menuButton());
    await fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(client.stateFilter).toBe('open');
  });

  it('opened again, the focus is on the entry that is on: Enter keeps the filter', async () => {
    const { client } = show();
    client.setStateFilter('saved');
    await tick();
    menuButton().focus();
    await fireEvent.click(menuButton());
    await tick();
    await Promise.resolve();
    expect(document.activeElement?.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement?.textContent).toContain('Only saved');
    await fireEvent.click(document.activeElement!);
    expect(client.stateFilter).toBe('saved');
  });

  it('closes its menu on a click elsewhere', async () => {
    show();
    await fireEvent.click(menuButton());
    expect(screen.getByRole('menu')).toBeTruthy();
    await fireEvent.click(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('stopped, a notice that closes by itself starts no timer', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      const { client } = connectedView(sample());
      client.stop();
      expect(vi.getTimerCount()).toBe(0);
      client.showNotice('Late', { transient: true });
      client.connect();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stopped just after the connection dropped, it does not wait to connect again', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      const disconnected: (() => void)[] = [];
      const port = {
        name: 'tree-view',
        postMessage: vi.fn(),
        onMessage: { addListener: () => undefined },
        onDisconnect: { addListener: (l: () => void) => disconnected.push(l) },
        disconnect: vi.fn(),
      };
      const connect = vi
        .spyOn(browser.runtime, 'connect')
        .mockReturnValue(port as unknown as Browser.runtime.Port);
      const client = new TreeClient();
      client.connect();
      // The background drops the connection: the client waits to connect again, and to
      // say when that takes long.
      for (const listener of disconnected) listener();
      expect(vi.getTimerCount()).toBe(2);
      client.stop();
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(60_000);
      expect(connect).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stores nothing: neither in the browser storage nor in the page', async () => {
    const { client } = show();
    const before = await fakeBrowser.storage.local.get(null);
    client.setStateFilter('saved');
    expect(await fakeBrowser.storage.local.get(null)).toEqual(before);
    expect(localStorage.length).toBe(0);
  });
});

describe('the state filter in the tree view', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    localStorage.clear();
    vi.spyOn(fakeBrowser.runtime, 'getManifest').mockReturnValue({
      manifest_version: 3,
      name: 'Tab-Bat',
      version: '1.0.0',
    });
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([] as never);
    vi.spyOn(fakeBrowser.extension, 'isAllowedIncognitoAccess').mockResolvedValue(true as never);
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());

  async function treeView() {
    const listeners: ((message: ToViewMessage) => void)[] = [];
    const disconnected: (() => void)[] = [];
    const port = {
      name: 'tree-view',
      postMessage: vi.fn(),
      onMessage: { addListener: (l: (message: ToViewMessage) => void) => listeners.push(l) },
      onDisconnect: { addListener: (l: () => void) => disconnected.push(l) },
      disconnect: vi.fn(),
    };
    const connect = vi
      .spyOn(browser.runtime, 'connect')
      .mockReturnValue(port as unknown as Browser.runtime.Port);
    render(App);
    await tick();
    for (const listener of listeners) listener({ type: 'snapshot', nodes: [...sample().values()] });
    await vi.waitFor(() => expect(row('plain')).not.toBeNull());
    return { port, connect, disconnected };
  }

  const row = (id: NodeId) => document.querySelector(`.row[data-id="${id}"]`);
  const shownRows = () =>
    [...document.querySelectorAll<HTMLElement>('.tree .row[data-id]')].map((r) => r.dataset.id);
  const searchBox = () => screen.getByRole('searchbox', { name: t.tree.searchLabel });

  async function choose(name: RegExp) {
    await fireEvent.click(menuButton());
    await fireEvent.click(screen.getByRole('menuitemradio', { name }));
    await tick();
  }

  it('hides what is not in the state, and the search mode button with it', async () => {
    await treeView();
    expect(shownRows()).toEqual(['open', 'live', 'kept', 'fav', 'fav-tab', 'plain', 'plain-tab']);
    await choose(/Only saved/);
    await vi.waitFor(() =>
      expect(shownRows()).toEqual(['open', 'kept', 'fav', 'fav-tab', 'plain', 'plain-tab']),
    );
    expect(screen.queryByRole('button', { name: t.tree.searchMode })).toBeNull();
    expect(screen.getByText(t.tree.matches(3))).toBeTruthy();
  });

  it('combines with the search', async () => {
    await treeView();
    await choose(/Only favorites/);
    await fireEvent.input(searchBox(), { target: { value: 'plain' } });
    await fireEvent.keyDown(searchBox(), { key: 'Enter' });
    await vi.waitFor(() => expect(screen.getByText(t.tree.nothingFound)).toBeTruthy());
  });

  it('Enter in the empty search goes through what the filter leaves', async () => {
    await treeView();
    await choose(/Only saved/);
    expect((searchBox() as HTMLInputElement).value).toBe('');
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    searchBox().dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(screen.getByText('1/3')).toBeTruthy());
    await fireEvent.keyDown(searchBox(), { key: 'Enter', shiftKey: true });
    await vi.waitFor(() => expect(screen.getByText('3/3')).toBeTruthy());
  });

  it('Esc in the search clears the search and the filter at once', async () => {
    await treeView();
    await choose(/Only open/);
    await fireEvent.input(searchBox(), { target: { value: 'live' } });
    await fireEvent.keyDown(searchBox(), { key: 'Enter' });
    await vi.waitFor(() => expect(shownRows()).toEqual(['open', 'live']));
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    searchBox().dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(shownRows()).toHaveLength(7));
    expect((searchBox() as HTMLInputElement).value).toBe('');
    expect(menuButton().getAttribute('aria-label')).toBe('Filter by state');
  });

  it('Esc clears the filter alone too, and the ✕ says it clears both', async () => {
    await treeView();
    await choose(/Only open/);
    const clear = screen.getByRole('button', { name: t.tree.clearSearchAndFilter });
    await fireEvent.click(clear);
    await vi.waitFor(() => expect(shownRows()).toHaveLength(7));
    expect(screen.queryByRole('button', { name: t.tree.clearSearchAndFilter })).toBeNull();

    await choose(/Only open/);
    await fireEvent.keyDown(searchBox(), { key: 'Escape' });
    await vi.waitFor(() => expect(shownRows()).toHaveLength(7));
  });

  it('leaves nothing running once the view closes, also a row it was about to show', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    await treeView();
    await choose(/Only open/);
    await fireEvent.input(searchBox(), { target: { value: 'live' } });
    await fireEvent.keyDown(searchBox(), { key: 'Enter' });
    await vi.waitFor(() => expect(shownRows()).toEqual(['open', 'live']));
    // Clearing brings the focused hit into view: rows have no height here, so that waits.
    await fireEvent.keyDown(searchBox(), { key: 'Escape' });
    await vi.waitFor(() => expect(shownRows()).toHaveLength(7));
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closed, it lets the connection go and connects no more, also when it drops', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const { port, connect, disconnected } = await treeView();
    expect(connect).toHaveBeenCalledTimes(1);
    // Typing that the search still waits to apply (Svelte's own timer of the event done).
    await fireEvent.input(searchBox(), { target: { value: 'pla' } });
    vi.advanceTimersByTime(0);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
    expect(port.disconnect).toHaveBeenCalledTimes(1);
    port.postMessage.mockClear();
    // The background drops the connection as well: no reconnecting, no ping.
    for (const listener of disconnected) listener();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(port.postMessage).not.toHaveBeenCalled();
  });
});
