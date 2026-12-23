import { describe, expect, it } from 'vitest';
import type { Browser } from 'wxt/browser';
import { placeholderUrl } from '../placeholder';
import { Tree } from '../tree/tree';
import { TreeSync } from '../tree/sync';
import { ROOT_ID } from '../tree/types';
import { toBrowserTab, toBrowserWindow } from './browser-read';

const tab = (extra: Partial<Browser.tabs.Tab>): Browser.tabs.Tab =>
  ({
    id: 5,
    windowId: 1,
    index: 0,
    url: 'https://example.com/a',
    title: 'A',
    pinned: false,
    active: true,
    highlighted: true,
    incognito: false,
    discarded: false,
    autoDiscardable: true,
    groupId: -1,
    selected: true,
    frozen: false,
    ...extra,
  }) as Browser.tabs.Tab;

describe('the browser as the tree sees it', () => {
  it('a tab with what the tree keeps of it', () => {
    expect(toBrowserTab(tab({ splitViewId: 7 } as Partial<Browser.tabs.Tab>))).toMatchObject({
      id: 5,
      windowId: 1,
      url: 'https://example.com/a',
      title: 'A',
      splitViewId: 7,
    });
  });

  it('the Firefox container of a tab, never the default or a private one', () => {
    const inStore = (cookieStoreId: string) =>
      toBrowserTab(tab({ cookieStoreId } as Partial<Browser.tabs.Tab>))?.container;
    expect(inStore('firefox-container-3')).toBe('firefox-container-3');
    expect(inStore('firefox-default')).toBeUndefined();
    expect(inStore('firefox-private')).toBeUndefined();
    expect(toBrowserTab(tab({}))?.container).toBeUndefined();
  });

  it('sound, muting and being unloaded', () => {
    expect(
      toBrowserTab(tab({ audible: true, mutedInfo: { muted: true }, discarded: true })),
    ).toMatchObject({
      audible: true,
      muted: true,
      discarded: true,
    });
  });

  it('no id, or the address while loading', () => {
    expect(toBrowserTab(tab({ id: -1 }))).toBeUndefined();
    expect(toBrowserTab(tab({ url: '', pendingUrl: 'https://example.com/b' }))?.url).toBe(
      'https://example.com/b',
    );
  });

  it('a placeholder stands for the tab it replaces', () => {
    const url = placeholderUrl('https://example.com/x', 'X', 'blocked');
    expect(toBrowserTab(tab({ url, title: 'Platzhalter' }))).toMatchObject({
      url: 'https://example.com/x',
      title: 'X',
    });
  });

  it('a window: its tabs, its bounds, private or not, its groups only', () => {
    const window = {
      id: 1,
      focused: true,
      alwaysOnTop: false,
      incognito: true,
      left: 0,
      top: 0,
      width: 800,
      height: 600,
      state: 'normal',
      tabs: [tab({})],
    } as Browser.windows.Window;
    const converted = toBrowserWindow(window, [
      { id: 3, title: 'G', color: 'blue', collapsed: false, windowId: 1 },
      { id: 4, title: 'H', color: 'red', collapsed: false, windowId: 2 },
    ]);
    expect(converted).toMatchObject({
      id: 1,
      incognito: true,
      bounds: { left: 0, top: 0, width: 800, height: 600 },
    });
    expect(converted?.tabs).toHaveLength(1);
    expect(converted?.groups?.map((g) => g.id)).toEqual([3]);
  });

  it('a popup window says so, a normal one does not', () => {
    const window = (type: string) =>
      ({
        id: 1,
        focused: true,
        alwaysOnTop: false,
        incognito: false,
        type,
        tabs: [],
      }) as unknown as Browser.windows.Window;
    expect(toBrowserWindow(window('popup'))?.popup).toBe(true);
    expect(toBrowserWindow(window('normal'))).not.toHaveProperty('popup');
  });

  it('groups that lack one its tabs name are unknown, not gone', () => {
    const window = {
      id: 1,
      focused: false,
      incognito: false,
      alwaysOnTop: false,
      tabs: [tab({ id: 10 }), tab({ id: 11, groupId: 3 })],
    } as Browser.windows.Window;
    const group = { id: 3, windowId: 1, color: 'blue' as const, collapsed: false };
    expect(toBrowserWindow(window, [group])?.groups?.map((g) => g.id)).toEqual([3]);
    // Closed, or ungrouped, between the read of the tabs and that of the groups.
    expect(toBrowserWindow(window, [])?.groups).toBeUndefined();
    expect(toBrowserWindow(window, [{ ...group, windowId: 2 }])?.groups).toBeUndefined();
    // No tab names a group: read, and there are none.
    expect(toBrowserWindow({ ...window, tabs: [tab({ id: 10 })] }, [])?.groups).toEqual([]);
  });

  it('a window closed while it was read, with a tab in a group, goes to the archive whole', () => {
    const sync = new TreeSync(Tree.empty());
    const window = {
      id: 1,
      focused: false,
      incognito: false,
      alwaysOnTop: false,
      tabs: [tab({ id: 10 }), tab({ id: 11, groupId: 3 })],
    } as Browser.windows.Window;
    const group = { id: 3, windowId: 1, color: 'blue' as const, collapsed: false };
    sync.syncWindow(toBrowserWindow(window, [group])!);
    const id = sync.tree.childrenOf(ROOT_ID)[0]!.id;
    // The read of an event right before the close: the tabs still there, the group gone.
    sync.syncWindow(toBrowserWindow(window, [])!);
    for (const tabId of [10, 11]) sync.tabRemoved(tabId, { isWindowClosing: true });
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    expect(sync.tree.childrenOf(ROOT_ID)).toMatchObject([{ id, archivedAt: expect.any(Number) }]);
    expect(sync.tree.descendantsOf(id).map((n) => n.type)).toEqual(['tab', 'group', 'tab']);
  });
});
