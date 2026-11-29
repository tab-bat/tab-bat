import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { closeRestoredTreeWindows, handleWindowRemoved, showTreeWindow } from './tree-window';

describe('showTreeWindow', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('opens only one tree window', async () => {
    const windowsBefore = (await fakeBrowser.windows.getAll()).length;

    const first = await showTreeWindow();
    const second = await showTreeWindow();

    expect(second).toBe(first);
    expect(await fakeBrowser.windows.getAll()).toHaveLength(windowsBefore + 1);
  });

  it('reuses a tree window that the browser restored', async () => {
    // The fake browser does not create tabs for windows.create({ url }), so add it by hand.
    const restored = (await fakeBrowser.windows.create({}))!;
    await fakeBrowser.tabs.create({
      windowId: restored.id,
      url: fakeBrowser.runtime.getURL('/tree.html'),
    });
    const windowsBefore = (await fakeBrowser.windows.getAll()).length;

    expect(await showTreeWindow()).toBe(restored.id);
    expect(await fakeBrowser.windows.getAll()).toHaveLength(windowsBefore);
  });

  it('opens a new tree window after the old one was closed', async () => {
    const first = await showTreeWindow();
    await fakeBrowser.windows.remove(first);
    await handleWindowRemoved(first);

    const second = await showTreeWindow();

    expect(second).not.toBe(first);
  });
});

describe('closeRestoredTreeWindows', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  const treeUrl = () => fakeBrowser.runtime.getURL('/tree.html');
  const treeTabs = async () =>
    (await fakeBrowser.tabs.query({})).filter((tab) => tab.url === treeUrl());

  it('closes restored tree pages, also ones that appear a little later', async () => {
    await fakeBrowser.tabs.create({ url: treeUrl() });
    await fakeBrowser.tabs.create({ url: 'https://example.com/' });

    await closeRestoredTreeWindows(1000);
    await fakeBrowser.tabs.create({ url: treeUrl() });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(await treeTabs()).toEqual([]);
    expect(await fakeBrowser.tabs.query({ url: 'https://example.com/' })).toHaveLength(1);
  });

  it('stops once the tree window is asked for', async () => {
    await closeRestoredTreeWindows(1000);
    await showTreeWindow();
    await fakeBrowser.tabs.create({ url: treeUrl() });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(await treeTabs()).toHaveLength(1);
  });
});
