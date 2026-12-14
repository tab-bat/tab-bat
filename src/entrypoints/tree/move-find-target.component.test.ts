/**
 * "Move ›" → "Find a target …" in the Tab-Bat window: the quick list opens for the entries,
 * and the target picked there (typed, then Enter) gets them, as the other targets of "Move ›"
 * do. The quick list closes after the pick.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import { TestTree } from '@/lib/tree/test-tree';
import App from './App.svelte';

/** The Tab-Bat window behind a fake background: Office (o, tab a open), Archive saved. */
async function treeView() {
  const sent: FromViewMessage[] = [];
  let listeners: ((message: ToViewMessage) => void)[] = [];
  vi.spyOn(browser.runtime, 'connect').mockImplementation(() => {
    listeners = [];
    return {
      name: 'tree-view',
      postMessage: (message: FromViewMessage) => sent.push(message),
      onMessage: { addListener: (l: (message: ToViewMessage) => void) => listeners.push(l) },
      onDisconnect: { addListener: () => undefined },
      disconnect: () => undefined,
    } as unknown as Browser.runtime.Port;
  });
  render(App);
  await tick();
  const tree = new TestTree();
  tree.window('o', { chromeWindowId: 1, name: 'Office' });
  tree.tab('a', 'o', { chromeTabId: 11, url: 'https://example.com/a' });
  tree.window('s', { name: 'Archive' });
  tree.tab('st', 's', { url: 'https://example.com/st' });
  for (const listener of listeners) listener({ type: 'snapshot', nodes: [...tree.nodes.values()] });
  await vi.waitFor(() => expect(document.querySelector('.row[data-id="a"]')).not.toBe(null));
  sent.length = 0;
  return { sent };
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
  await fakeBrowser.storage.local.set({ language: 'en' });
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('"Find a target …" of "Move ›"', () => {
  it('the target typed and picked with Enter gets the tab; the quick list closes', async () => {
    const { sent } = await treeView();
    await fireEvent.contextMenu(document.querySelector('.row[data-id="a"]')!);
    await fireEvent.click(screen.getByRole('menuitem', { name: t.contextMenu.move }));
    await tick();
    await fireEvent.click(screen.getByRole('menuitem', { name: t.linkMenu.find }));
    await tick();
    const field = await vi.waitFor(() => screen.getByRole<HTMLInputElement>('combobox'));
    await fireEvent.input(field, { target: { value: 'Archive' } });
    await tick();
    await fireEvent.keyDown(field, { key: 'Enter' });
    await tick();
    expect(sent.filter((m) => m.type === 'move-to-target')).toEqual([
      { type: 'move-to-target', nodeIds: ['a'], targetId: 's' },
    ]);
    expect(screen.queryByRole('combobox')).toBe(null);
  });
});
