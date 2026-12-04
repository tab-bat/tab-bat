/**
 * Keys under an open dialog, in the whole tree view: Ctrl+F in the open help searches the
 * help, never the tree's search behind it, and no shortcut of the tree acts on the tree
 * behind any open dialog.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import App from './App.svelte';

/** The tree view behind a fake background; `sent` holds what it asks for. */
function treeView() {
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
  const view = render(App);
  return { ...view, sent };
}

/** A key pressed on an element, as the browser sends it: bubbling, cancelable. */
function press(target: Element, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('keys under an open dialog', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.runtime, 'getManifest').mockReturnValue({
      manifest_version: 3,
      name: 'Tab-Bat',
      version: '1.0.0',
    });
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([] as never);
    vi.spyOn(fakeBrowser.extension, 'isAllowedIncognitoAccess').mockResolvedValue(true as never);
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(undefined);
  });

  it('Ctrl+F goes to the tree search while no dialog is open', async () => {
    treeView();
    await tick();
    const treeSearch = screen.getByRole('searchbox', { name: t.tree.searchLabel });
    press(document.body, { key: 'f', ctrlKey: true });
    expect(document.activeElement).toBe(treeSearch);
  });

  it('Ctrl+F in the open help searches the help, not the tree', async () => {
    const { container } = treeView();
    await tick();
    const treeSearch = screen.getByRole('searchbox', { name: t.tree.searchLabel });
    await fireEvent.click(screen.getByRole('button', { name: t.help.button }));
    await tick();
    const helpSearch = screen.getByRole('searchbox', { name: t.help.searchLabel });
    const inside = container.querySelector('#help-copy')!;
    const event = press(inside, { key: 'f', ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(helpSearch);
    expect(document.activeElement).not.toBe(treeSearch);
    // Again from the help's own field: it stays there.
    press(helpSearch, { key: 'F', metaKey: true });
    expect(document.activeElement).toBe(helpSearch);
  });

  it('no shortcut of the tree acts behind an open dialog', async () => {
    const { container, sent } = treeView();
    await tick();
    await fireEvent.click(screen.getByRole('button', { name: t.help.button }));
    await tick();
    sent.length = 0;
    const inside = container.querySelector('#help-copy')!;
    const keys: KeyboardEventInit[] = [
      { key: 'z', ctrlKey: true },
      { key: 'y', ctrlKey: true },
      { key: 'x', ctrlKey: true },
      { key: 'a', ctrlKey: true },
      { key: 'Delete' },
      { key: '/' },
      { key: '?' },
      { key: 'n' },
    ];
    for (const init of keys) {
      expect(press(inside, init).defaultPrevented, init.key).toBe(false);
      expect(press(document.body, init).defaultPrevented, init.key).toBe(false);
    }
    expect(sent).toEqual([]);
    expect(document.activeElement).not.toBe(
      screen.getByRole('searchbox', { name: t.tree.searchLabel }),
    );
  });
});
