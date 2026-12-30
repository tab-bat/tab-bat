/**
 * Moving and copying windows into another list from the context menu, as the user sees it:
 * "Move all windows to ›" and "Copy all windows to ›" at a list's head, and the lists in
 * "Move ›" and "Copy into list ›" of a window. They go the way of a drop on the list's head,
 * with its question before entries leave a private list.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { isPortableKey } from '@/lib/portable-settings';
import { sortFavoritesFirstSetting } from '@/lib/settings';
import type { ListInfo } from '@/lib/tree/lists';
import { listId, TestTree } from '@/lib/tree/test-tree';
import { MAIN_LIST, type ListId } from '@/lib/tree/types';
import { asking } from '@/lib/ui/ask.svelte';
import { connectedView } from '@/test/view';
import ConfirmAcross from './ConfirmAcross.svelte';
import ContextMenu from './ContextMenu.svelte';

const WORK = listId('work');
const VAULT = listId('vault');
const READ = listId('read');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main' },
  { id: WORK, name: 'Work' },
  { id: VAULT, name: 'Vault', private: true },
  { id: READ, name: 'Read' },
];
const text = t.contextMenu;

/** Main: an open and a saved window and an archived one; Vault and Read: one window each. */
function show() {
  const tree = new TestTree();
  tree.window('open', { chromeWindowId: 1 });
  tree.tab('t', 'open', { chromeTabId: 1 });
  tree.window('old', { archivedAt: 1 });
  tree.tab('o', 'old');
  tree.window('saved');
  tree.tab('u', 'saved');
  tree.window('v', { listId: VAULT });
  tree.tab('vt', 'v');
  tree.window('r', { listId: READ });
  tree.tab('rt', 'r');
  vi.spyOn(browser.extension, 'isAllowedIncognitoAccess').mockResolvedValue();
  const view = connectedView(tree.nodes);
  view.client.lists = LISTS;
  view.client.listStatus = { [READ]: 'passive' };
  render(ContextMenu, { client: view.client });
  render(ConfirmAcross, { client: view.client });
  return view;
}

const item = (name: string) => screen.getByRole('menuitem', { name });
/** The entries' labels, without the keys shown beside them. */
const labels = () =>
  screen
    .queryAllByRole('menuitem')
    .map((button) => button.querySelector('.label')?.textContent?.trim());

describe("moving all windows from a list's head", () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.restoreAllMocks();
  });

  async function head(client: ReturnType<typeof show>['client'], list: ListId) {
    client.contextMenu = { nodeId: '', listId: list, x: 0, y: 0 };
    await tick();
  }

  it('moves its open and saved windows into the list chosen, the archive stays', async () => {
    const { client, sent } = show();
    await head(client, MAIN_LIST);
    await fireEvent.click(item(text.moveAllWindows));
    // The other active lists; not the read-only one, not the list itself.
    expect(screen.getByText(text.moveAllHeading)).toBeTruthy();
    expect(labels()).toEqual(['Work', 'Vault', text.back]);
    await fireEvent.click(item('Work'));
    expect(sent).toEqual([{ type: 'move-to-list', nodeIds: ['open', 'saved'], listId: WORK }]);
    expect(client.contextMenu).toBeUndefined();
  });

  it('copies them, as saved entries', async () => {
    const { client, sent } = show();
    await head(client, MAIN_LIST);
    await fireEvent.click(item(text.copyAllWindows));
    expect(screen.getByText(text.copyAllHeading)).toBeTruthy();
    await fireEvent.click(item('Vault'));
    expect(sent).toEqual([
      { type: 'move-to-list', nodeIds: ['open', 'saved'], listId: VAULT, copy: true },
    ]);
  });

  it('out of a private list: asks first, and moves only on yes', async () => {
    const { client, sent } = show();
    await head(client, VAULT);
    await fireEvent.click(item(text.moveAllWindows));
    await fireEvent.click(item('Main'));
    expect(sent).toEqual([]);
    expect(client.confirmAcross?.leaving).toEqual(['Vault']);
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(sent).toEqual([]);

    await head(client, VAULT);
    await fireEvent.click(item(text.moveAllWindows));
    await fireEvent.click(item('Main'));
    await fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    expect(sent).toEqual([
      { type: 'move-to-list', nodeIds: ['v'], listId: MAIN_LIST, leave: true },
    ]);
  });

  it('a read-only list offers nothing of it', async () => {
    const { client } = show();
    await head(client, READ);
    expect(labels()).not.toContain(text.moveAllWindows);
    expect(labels()).not.toContain(text.copyAllWindows);
  });
});

describe('a window into another list', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.restoreAllMocks();
  });

  it('"Move ›" offers the other active lists', async () => {
    const { client, sent } = show();
    client.contextMenu = { nodeId: 'saved', x: 0, y: 0 };
    await tick();
    await fireEvent.click(item(text.move));
    expect(labels()).toEqual([
      text.moveByClick,
      text.moveToStart,
      text.moveToEnd,
      text.moveToList('Work'),
      text.moveToList('Vault'),
      text.back,
    ]);
    await fireEvent.click(item(text.moveToList('Work')));
    expect(sent).toEqual([{ type: 'move-to-list', nodeIds: ['saved'], listId: WORK }]);
  });

  it('"Copy into list ›" copies it there', async () => {
    const { client, sent } = show();
    client.contextMenu = { nodeId: 'open', x: 0, y: 0 };
    await tick();
    await fireEvent.click(item(text.copyToList));
    expect(screen.getByText(text.copyToListHeading)).toBeTruthy();
    await fireEvent.click(item('Work'));
    expect(sent).toEqual([{ type: 'move-to-list', nodeIds: ['open'], listId: WORK, copy: true }]);
  });
});

describe('the menu and the focus', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.restoreAllMocks();
  });

  it('a greyed entry is reached by the arrow keys, says why, and does nothing', async () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 1, active: true });
    tree.tab('b', 'w', { chromeTabId: 2 });
    vi.spyOn(browser.extension, 'isAllowedIncognitoAccess').mockResolvedValue();
    const { client, sent } = connectedView(tree.nodes);
    render(ContextMenu, { client });
    client.contextMenu = { nodeId: 'a', x: 0, y: 0 };
    await tick();

    const greyed = item(text.unloadTab);
    expect(greyed.getAttribute('aria-disabled')).toBe('true');
    expect(greyed.hasAttribute('disabled')).toBe(false);
    // Its reason is its description, and visible under the label.
    const hint = document.getElementById(greyed.getAttribute('aria-describedby')!);
    expect(hint?.textContent).toBe(text.unloadActiveHint);
    expect(greyed.textContent).toContain(text.unloadActiveHint);

    const menu = screen.getByRole('menu');
    let steps = 0;
    while (document.activeElement !== greyed && steps < 20) {
      await fireEvent.keyDown(menu, { key: 'ArrowDown' });
      steps++;
    }
    expect(document.activeElement).toBe(greyed);
    await fireEvent.keyDown(greyed, { key: 'Enter' });
    await fireEvent.click(greyed);
    expect(sent).toEqual([]);
    expect(client.contextMenu).toBeDefined();
  });

  it('a list of choices takes the focus on its first entry, and "‹ Back" returns it', async () => {
    const { client, sent } = show();
    client.contextMenu = { nodeId: '', listId: MAIN_LIST, x: 0, y: 0 };
    await tick();
    const menu = screen.getByRole('menu');
    // Shorter than the group it replaces: the entry that had the focus is gone.
    item(text.sortWindows).focus();
    await fireEvent.click(item(text.sortWindows));
    await tick();
    expect(screen.getByText(text.sortHeading)).toBeTruthy();
    expect(document.activeElement).toBe(item(text.sortByName));
    // The choices are a group named by the heading: a screen reader says which list opened.
    expect(
      screen.getByRole('group', { name: text.sortHeading }).contains(item(text.sortByName)),
    ).toBe(true);
    // Each order in both directions, the two next to each other; ↓ goes on past the line.
    await fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item(text.sortByNameReversed));
    await fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item(text.sortByTabs));
    // Back, then ← does the same.
    await fireEvent.click(item(text.back));
    await tick();
    expect(document.activeElement).toBe(item(text.sortWindows));
    await fireEvent.click(item(text.sortWindows));
    await tick();
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    await tick();
    expect(document.activeElement).toBe(item(text.sortWindows));
    // → opens it as Enter does; on an entry without "›" it does nothing.
    await fireEvent.keyDown(item(text.sortWindows), { key: 'ArrowRight' });
    await tick();
    expect(document.activeElement).toBe(item(text.sortByName));
    await fireEvent.keyDown(item(text.sortByName), { key: 'ArrowRight' });
    await tick();
    expect(sent).toEqual([]);
    await fireEvent.click(item(text.sortByTabsReversed));
    expect(sent).toEqual([{ type: 'sort-windows', listId: MAIN_LIST, by: 'tabs', reversed: true }]);
  });

  it('"Favorites first" is a switch: the menu stays, the focus too, and it is remembered', async () => {
    const { client, sent } = show();
    client.contextMenu = { nodeId: '', listId: MAIN_LIST, x: 0, y: 0 };
    await tick();
    await fireEvent.click(item(text.sortWindows));
    await tick();
    const box = () => screen.getByRole('menuitemcheckbox', { name: text.sortFavoritesFirst });
    expect(box().getAttribute('aria-checked')).toBe('false');
    const groupsAlone = () => screen.getByRole('menuitem', { name: text.sortKeepOrder });
    expect(groupsAlone().getAttribute('aria-disabled')).toBe('true');
    await fireEvent.click(groupsAlone());
    expect(sent).toEqual([]);
    expect(client.contextMenu).toBeDefined();
    box().focus();
    // → opens lists of choices only.
    await fireEvent.keyDown(box(), { key: 'ArrowRight' });
    await tick();
    expect(box().getAttribute('aria-checked')).toBe('false');
    await fireEvent.click(box());
    await tick();
    expect(client.contextMenu).toBeDefined();
    expect(box().getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(box());
    await vi.waitFor(async () => expect(await sortFavoritesFirstSetting.getValue()).toBe(true));
    // Only on this device: not among the settings that travel.
    expect(isPortableKey('sortFavoritesFirst')).toBe(false);
    expect(sent).toEqual([]);
    expect(groupsAlone().getAttribute('aria-disabled')).toBeNull();
    await fireEvent.click(groupsAlone());
    expect(sent).toEqual([
      { type: 'sort-windows', listId: MAIN_LIST, by: 'kept', favoritesFirst: true },
    ]);
    expect(client.contextMenu).toBeUndefined();
    // The next view starts with it, and one open meanwhile follows.
    const next = connectedView(new TestTree().nodes).client;
    next.watchSettings();
    await vi.waitFor(() => expect(next.sortFavoritesFirst).toBe(true));
    client.setSortFavoritesFirst(false);
    await vi.waitFor(() => expect(next.sortFavoritesFirst).toBe(false));
  });

  it('Esc in a list of choices goes back one level; from the entries it closes the menu', async () => {
    const { client } = show();
    client.contextMenu = { nodeId: '', listId: MAIN_LIST, x: 0, y: 0 };
    await tick();
    item(text.sortWindows).focus();
    await fireEvent.click(item(text.sortWindows));
    await tick();
    await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await tick();
    expect(client.contextMenu).toBeDefined();
    expect(screen.queryByText(text.sortHeading)).toBeNull();
    expect(document.activeElement).toBe(item(text.sortWindows));
    await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await tick();
    expect(client.contextMenu).toBeUndefined();
  });

  it('a longer list of choices starts on its first entry, not on one at the same place', async () => {
    const { client } = show();
    client.contextMenu = { nodeId: 'saved', x: 0, y: 0 };
    await tick();
    item(text.move).focus();
    await fireEvent.click(item(text.move));
    await tick();
    // Its first choice (named with the key beside it), not "Into the list “Work”" at the place
    // "Move ›" had.
    expect(document.activeElement?.querySelector('.label')?.textContent?.trim()).toBe(
      text.moveByClick,
    );
  });

  it('closes when the focus goes elsewhere on the page (Ctrl+F to the search)', async () => {
    const { client } = show();
    const search = document.createElement('input');
    document.body.append(search);
    try {
      client.contextMenu = { nodeId: 'open', x: 0, y: 0 };
      await tick();
      // Going to a list of choices inside the menu keeps it open.
      await fireEvent.click(item(text.copyToList));
      expect(client.contextMenu).toBeDefined();
      item('Work').focus();
      search.focus();
      await tick();
      expect(client.contextMenu).toBeUndefined();
      expect(document.activeElement).toBe(search);
    } finally {
      search.remove();
    }
  });
});

describe('"Move ›" of a tab: the targets of "Add link to"', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.restoreAllMocks();
  });

  /** A tab in "Office"; "Read" open with the group "News"; "Later" saved. */
  async function tabMenu() {
    const tree = new TestTree();
    tree.window('o', { chromeWindowId: 1, name: 'Office' });
    tree.tab('a', 'o', { chromeTabId: 1 });
    tree.window('r', { chromeWindowId: 2, name: 'Read' });
    tree.group('g', 'r', { chromeGroupId: 5, title: 'News' });
    tree.window('l', { name: 'Later', favoriteAt: 1 });
    vi.spyOn(browser.extension, 'isAllowedIncognitoAccess').mockResolvedValue();
    const view = connectedView(tree.nodes);
    render(ContextMenu, { client: view.client });
    view.client.contextMenu = { nodeId: 'a', x: 0, y: 0 };
    await tick();
    item(text.move).focus();
    await fireEvent.click(item(text.move));
    await tick();
    return view;
  }

  it('lists nested by window; "‹ Back" and ← go one list back, the focus on what opened it', async () => {
    const { sent } = await tabMenu();
    const open = `${t.linkMenu.openWindows} ›`;
    expect(labels()).toEqual([
      text.moveByClick,
      text.moveToStart,
      text.moveToEnd,
      '★ Later (0)',
      open,
      t.linkMenu.find,
      text.back,
    ]);
    item(open).focus();
    await fireEvent.click(item(open));
    await tick();
    expect(labels()).toEqual(['Read (0) ›', text.back]);
    expect(document.activeElement).toBe(item('Read (0) ›'));
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    await tick();
    expect(labels()).toEqual([t.linkMenu.wholeWindow, 'News (0)', text.back]);
    expect(document.activeElement).toBe(item(t.linkMenu.wholeWindow));
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    await tick();
    expect(document.activeElement).toBe(item('Read (0) ›'));
    await fireEvent.click(item(text.back));
    await tick();
    expect(document.activeElement).toBe(item(open));
    await fireEvent.click(item(open));
    await tick();
    await fireEvent.click(item('Read (0) ›'));
    await tick();
    await fireEvent.click(item('News (0)'));
    expect(sent).toEqual([{ type: 'move-to-target', nodeIds: ['a'], targetId: 'g' }]);
  });

  it('"Find a target …" opens the quick list to pick one, the menu closes', async () => {
    const { client } = await tabMenu();
    await fireEvent.click(item(t.linkMenu.find));
    expect(client.contextMenu).toBeUndefined();
    expect(client.movePicking).toEqual(['a']);
  });
});

describe('the menu of a tab in the queue of a window worked tab by tab', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.restoreAllMocks();
  });

  /** Waiting in w: a, b, c; opened by a right-click on the number of b. */
  async function numberMenu() {
    const tree = new TestTree();
    tree.window('w', { nextOnClose: 'order' });
    for (const [at, id] of ['a', 'b', 'c'].entries()) tree.tab(id, 'w', { queueOrder: at });
    vi.spyOn(browser.extension, 'isAllowedIncognitoAccess').mockResolvedValue();
    const view = connectedView(tree.nodes);
    render(ContextMenu, { client: view.client });
    view.client.contextMenu = { nodeId: 'b', x: 0, y: 0, choosing: 'queue' };
    await tick();
    return view;
  }

  it('opens with the entries of "Queue ›", the focus on the first; back leads to the menu', async () => {
    await numberMenu();
    expect(screen.getByRole('group', { name: text.queueHeading })).toBeTruthy();
    expect(document.activeElement).toBe(item(text.queueFirst));
    await fireEvent.click(item(text.back));
    await tick();
    expect(document.activeElement).toBe(item(text.queue));
  });

  it('"Move to place …" asks for the number; anything else changes nothing and says so', async () => {
    const { client, sent } = await numberMenu();
    const ask = async (answer: string | undefined) => {
      client.contextMenu = { nodeId: 'b', x: 0, y: 0, choosing: 'queue' };
      await tick();
      await fireEvent.click(item(text.queueToPlace));
      expect(asking.current).toMatchObject({
        title: 'Move to place',
        label: 'Place in the queue (1 to 3)',
        value: '2',
      });
      asking.current?.answer(answer);
      await tick();
    };
    await ask('3');
    expect(sent).toEqual([{ type: 'queue', nodeIds: ['b'], move: 3 }]);
    await ask('99');
    expect(sent.at(-1)).toEqual({ type: 'queue', nodeIds: ['b'], move: 99 });
    await ask(undefined);
    await ask('first');
    expect(sent).toHaveLength(2);
    expect(client.notice).toBe(t.tree.queuePlaceNoNumber);
  });
});
