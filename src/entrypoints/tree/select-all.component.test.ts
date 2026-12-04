/**
 * Ctrl+A in the whole tree view: each press widens the selection by a step (the window, its
 * list, the normal lists, the private lists, the private windows, everything with the
 * archive), from a row, a list's head or the archive's head; Esc and a click start over; the
 * read-only lists are never part of it. And what usually follows: a move or copy of such a
 * selection with entries of a private list or of the private windows asks first, on every
 * way there is (a list's head, the context menu, a drop on a row, merging); Delete leaves
 * nothing anywhere else.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import type { ListInfo } from '@/lib/tree/lists';
import { nextSelectAll, selectAllSteps } from '@/lib/tree/select-all';
import { visibleOrder } from '@/lib/tree/selection';
import { listId, TestTree } from '@/lib/tree/test-tree';
import { MAIN_LIST, PRIVATE_LIST, type NodeId } from '@/lib/tree/types';
import { connectedView } from '@/test/view';
import App from './App.svelte';

const WORK = listId('work');
const VAULT = listId('vault');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: '' },
  { id: WORK, name: 'Work' },
  { id: VAULT, name: 'Vault', private: true },
];

/**
 * My list: w1 (a, b), w2 (c); Work: w3 (d); Vault (private): v (h); private windows: p (e);
 * archive: x (g).
 */
function sample() {
  const tree = new TestTree();
  tree.window('w1');
  tree.tab('a', 'w1');
  tree.tab('b', 'w1');
  tree.window('w2');
  tree.tab('c', 'w2');
  tree.window('w3', { listId: WORK });
  tree.tab('d', 'w3');
  tree.window('v', { listId: VAULT });
  tree.tab('h', 'v');
  tree.window('p', { listId: PRIVATE_LIST, chromeWindowId: 9 });
  tree.tab('e', 'p', { chromeTabId: 9 });
  tree.window('x', { archivedAt: 5 });
  tree.tab('g', 'x');
  return tree.nodes;
}

const MINE = ['w1', 'a', 'b', 'w2', 'c'];
const NORMAL = [...MINE, 'w3', 'd'];
const PRIVATE_LISTS = [...NORMAL, 'v', 'h'];
const PRIVATE_WINDOWS = [...PRIVATE_LISTS, 'p', 'e'];
const ALL = [...PRIVATE_WINDOWS, 'x', 'g'];

/** The tree view behind a fake background that sent the sample tree; `sent` is what it got. */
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
  const view = render(App);
  await tick();
  const other = new TestTree();
  other.window('r1');
  other.tab('r', 'r1');
  for (const listener of listeners) {
    listener({ type: 'snapshot', nodes: [...sample().values()] });
    // A read-only list, under "Other lists".
    listener({
      type: 'remotes',
      remotes: [
        {
          machine: { id: 'list:old', name: 'Old', browser: 'Chrome', app: '1.0.0' },
          writtenAt: 1,
          nodes: [...other.nodes.values()],
        },
      ],
    });
  }
  // The lists come from storage, after the first rendering.
  await vi.waitFor(() => expect(document.querySelector('[data-list-head="vault"]')).not.toBe(null));
  // What the view sent while starting (pings, questions) is not what the tests look at.
  sent.length = 0;
  return { view, sent };
}

/** The ids of the selected rows, top to bottom. */
const selected = () =>
  [...document.querySelectorAll('[role="treeitem"][aria-selected="true"]')].map(
    (item) => item.closest<HTMLElement>('.row')!.dataset.id!,
  );

const rowOf = (id: NodeId) =>
  document.querySelector(`.row[data-id="${id}"] [role="treeitem"]`) as HTMLElement;

/** A key pressed on an element, as the browser sends it: bubbling, cancelable. */
async function press(target: Element, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  await tick();
  return event;
}

/** Ctrl+A on a target, as many times as asked, with the selection after each. */
async function ctrlA(target: () => Element, times: number) {
  const after: NodeId[][] = [];
  for (let i = 0; i < times; i++) {
    const event = await press(target(), { key: 'a', ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    after.push(selected());
  }
  return after;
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
  await fakeBrowser.storage.local.set({ lists: LISTS });
  localStorage.setItem('tab-bat:archive-open', 'true');
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Ctrl+A step by step', () => {
  it('from a tab: its window, its list, the normal lists, the private list, the private windows, everything', async () => {
    await treeView();
    await fireEvent.click(rowOf('a'));
    expect(await ctrlA(() => rowOf('a'), 7)).toEqual([
      ['w1', 'a', 'b'],
      MINE,
      NORMAL,
      PRIVATE_LISTS,
      PRIVATE_WINDOWS,
      ALL,
      ALL,
    ]);
  });

  it('from a window of another list: its list is the window, so on to the normal lists', async () => {
    await treeView();
    await fireEvent.click(rowOf('w3'));
    expect(await ctrlA(() => rowOf('w3'), 3)).toEqual([['w3', 'd'], NORMAL, PRIVATE_LISTS]);
  });

  it('from a private list: the list, then the normal lists with it, then the private windows', async () => {
    await treeView();
    await fireEvent.click(rowOf('h'));
    expect(await ctrlA(() => rowOf('h'), 3)).toEqual([['v', 'h'], PRIVATE_LISTS, PRIVATE_WINDOWS]);
  });

  it('from a private window: the private windows, then the normal lists with them, then the private list', async () => {
    await treeView();
    await fireEvent.click(rowOf('e'));
    expect(await ctrlA(() => rowOf('e'), 4)).toEqual([
      ['p', 'e'],
      [...NORMAL, 'p', 'e'],
      PRIVATE_WINDOWS,
      ALL,
    ]);
  });

  it('from the archive: the window, then the lists step by step with the archive', async () => {
    await treeView();
    await fireEvent.click(rowOf('g'));
    expect(await ctrlA(() => rowOf('g'), 4)).toEqual([
      ['x', 'g'],
      [...NORMAL, 'x', 'g'],
      [...PRIVATE_LISTS, 'x', 'g'],
      ALL,
    ]);
  });

  it("from a list's head: its windows first", async () => {
    await treeView();
    await fireEvent.click(rowOf('a'));
    const head = () => document.querySelector('[data-list-head="work"] button')!;
    expect(await ctrlA(head, 3)).toEqual([['w3', 'd'], NORMAL, PRIVATE_LISTS]);
    const own = () => document.querySelector('[data-list-head="main"] button')!;
    await press(document.body, { key: 'Escape' });
    expect(await ctrlA(own, 1)).toEqual([MINE]);
  });

  it("from the archive's head: the archive, then the lists step by step with it", async () => {
    await treeView();
    const head = () => document.querySelector('[data-archive-head] button')!;
    expect(await ctrlA(head, 2)).toEqual([
      ['x', 'g'],
      [...NORMAL, 'x', 'g'],
    ]);
  });

  it('Esc and a click start over at the window', async () => {
    await treeView();
    await fireEvent.click(rowOf('a'));
    await ctrlA(() => rowOf('a'), 3);
    await press(rowOf('a'), { key: 'Escape' });
    expect(selected()).toEqual([]);
    expect(await ctrlA(() => rowOf('a'), 1)).toEqual([['w1', 'a', 'b']]);
    await fireEvent.click(rowOf('c'));
    expect(await ctrlA(() => rowOf('c'), 1)).toEqual([['w2', 'c']]);
  });

  it('the read-only lists are not part of it, nor does Ctrl+A in them select the tree', async () => {
    await treeView();
    const remote = await vi.waitFor(() => {
      const button = document.querySelector('.remotes button');
      expect(button).not.toBe(null);
      return button!;
    });
    const event = await press(remote, { key: 'a', ctrlKey: true });
    expect(event.defaultPrevented).toBe(false);
    expect(selected()).toEqual([]);
    // Everything in the tree is everything of the own lists and the archive.
    await fireEvent.click(rowOf('a'));
    expect((await ctrlA(() => rowOf('a'), 6)).at(-1)).toEqual(ALL);
    expect(document.querySelectorAll('.remotes .row.selected')).toHaveLength(0);
  });
});

/** The moves and copies among what the view sent, batches opened. */
const movesIn = (sent: readonly FromViewMessage[]) =>
  sent
    .flatMap((message) => (message.type === 'batch' ? message.messages : [message]))
    .filter((message) => ['move', 'move-to-list', 'copy'].includes(message.type));

const dialogTitle = () => document.querySelector('#confirmacross-title')?.textContent?.trim();

describe('after Ctrl+A: what leaves a private list or the private windows asks first', () => {
  /** Ctrl+A from the tab a, pressed `times` times. */
  async function selectFromA(times: number) {
    const view = await treeView();
    await fireEvent.click(rowOf('a'));
    await ctrlA(() => rowOf('a'), times);
    return view;
  }

  /** The selection dragged by its tab a and dropped on a list's head. */
  async function dropOnHead(list: string) {
    await fireEvent.dragStart(document.querySelector('.row[data-id="a"]')!);
    await fireEvent.drop(document.querySelector(`[data-list-head="${list}"]`)!);
  }

  it('the normal lists, dropped on a list head: no question, they move', async () => {
    const { sent } = await selectFromA(3);
    await dropOnHead('work');
    expect(dialogTitle()).toBeUndefined();
    expect(movesIn(sent)).toEqual([
      { type: 'move-to-list', nodeIds: ['w1', 'w2', 'w3'], listId: WORK },
    ]);
  });

  it('with the private list, dropped on a list head: asked; Cancel moves nothing, yes moves', async () => {
    const { sent } = await selectFromA(4);
    await dropOnHead('work');
    expect(dialogTitle()).toBe(t.dialogs.leaveTitle(false));
    expect(document.body.textContent).toContain('“Vault”');
    expect(movesIn(sent)).toEqual([]);
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(movesIn(sent)).toEqual([]);

    await dropOnHead('work');
    await fireEvent.click(screen.getByRole('button', { name: t.dialogs.leaveButton(false) }));
    expect(movesIn(sent)).toEqual([
      { type: 'move-to-list', nodeIds: ['w1', 'w2', 'w3', 'v'], listId: WORK, leave: true },
    ]);
  });

  it('with the private windows, copied onto a list head: asked, also for a copy', async () => {
    const { sent } = await selectFromA(5);
    await fireEvent.dragStart(document.querySelector('.row[data-id="a"]')!);
    // With Ctrl: jsdom's drag events carry no keys, a mouse event does.
    const drop = new MouseEvent('drop', { bubbles: true, cancelable: true, ctrlKey: true });
    document.querySelector('[data-list-head="main"]')!.dispatchEvent(drop);
    await tick();
    expect(dialogTitle()).toBe(t.dialogs.leaveTitle(true));
    expect(document.body.textContent).toContain(t.dialogs.leavePrivateWindowsText(true));
    expect(movesIn(sent)).toEqual([]);
    await fireEvent.click(screen.getByRole('button', { name: t.dialogs.leaveButton(true) }));
    expect(movesIn(sent)).toEqual([
      {
        type: 'move-to-list',
        nodeIds: ['w1', 'w2', 'w3', 'v', 'p'],
        listId: MAIN_LIST,
        copy: true,
        leave: true,
      },
    ]);
  });

  it('with the private windows, moved onto a list head: asked, and they reopen', async () => {
    const { sent } = await selectFromA(5);
    await dropOnHead('work');
    expect(dialogTitle()).toBe(t.dialogs.acrossTitle(false));
    expect(document.body.textContent).toContain('“Vault”');
    expect(document.body.textContent).toContain(t.dialogs.leavePrivateWindowsText(false));
    expect(movesIn(sent)).toEqual([]);
    await fireEvent.click(screen.getByRole('button', { name: t.dialogs.acrossButton }));
    expect(movesIn(sent)).toEqual([
      {
        type: 'move-to-list',
        nodeIds: ['w1', 'w2', 'w3', 'v', 'p'],
        listId: WORK,
        reopen: true,
        leave: true,
      },
    ]);
  });

  /** The context menu of the selected window w1, and its entry `name`. */
  async function menuOf(name: string) {
    await fireEvent.contextMenu(document.querySelector('.row[data-id="w1"]')!);
    await fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(name) }));
  }

  it('"Move ›  Into the list": asked before the private list is left', async () => {
    const { sent } = await selectFromA(4);
    await menuOf(t.contextMenu.move);
    await fireEvent.click(
      screen.getByRole('menuitem', { name: new RegExp(t.contextMenu.moveToList('Work')) }),
    );
    expect(dialogTitle()).toBe(t.dialogs.leaveTitle(false));
    expect(movesIn(sent)).toEqual([]);
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(movesIn(sent)).toEqual([]);
  });

  it('"Copy into list ›": asked before copies leave the private list and the private windows', async () => {
    const { sent } = await selectFromA(5);
    await menuOf(t.contextMenu.copyToList);
    await fireEvent.click(screen.getByRole('menuitem', { name: /Work/ }));
    expect(dialogTitle()).toBe(t.dialogs.leaveTitle(true));
    expect(document.body.textContent).toContain('“Vault”');
    expect(document.body.textContent).toContain(t.dialogs.leavePrivateWindowsText(true));
    expect(movesIn(sent)).toEqual([]);
    await fireEvent.click(screen.getByRole('button', { name: t.dialogs.leaveButton(true) }));
    expect(movesIn(sent)).toEqual([
      {
        type: 'move-to-list',
        nodeIds: ['w1', 'w2', 'w3', 'v', 'p'],
        listId: WORK,
        copy: true,
        leave: true,
      },
    ]);
  });

  it('Delete deletes or closes each in its place: nothing moves, nothing leaves', async () => {
    const { sent } = await selectFromA(6);
    await press(rowOf('a'), { key: 'Delete' });
    expect(dialogTitle()).toBeUndefined();
    expect(movesIn(sent)).toEqual([]);
    const parts = sent.flatMap((message) => (message.type === 'batch' ? message.messages : []));
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every((message) => message.type === 'delete')).toBe(true);
  });
});

describe('after Ctrl+A: a drop on a row or merging asks first, through the real client', () => {
  /** The client with the selection of the `press`-th Ctrl+A from the tab a. */
  function selectedView(presses: number) {
    vi.spyOn(browser.extension, 'isAllowedIncognitoAccess').mockResolvedValue();
    const view = connectedView(sample());
    view.client.lists = LISTS;
    const order = visibleOrder(view.client.nodes, { archiveOpen: true });
    const steps = selectAllSteps(view.client.nodes, order, { kind: 'row', id: 'a' }, LISTS);
    for (let i = 0; i < presses; i++) {
      view.client.selectAll(nextSelectAll(steps, view.client.selection));
    }
    return { ...view, dragged: view.client.targetsFor('a') };
  }

  it('the normal lists, dropped after a window: no question', () => {
    const { client, sent, dragged } = selectedView(3);
    client.moveMany(dragged, 'w3', 'after');
    expect(client.confirmAcross).toBeUndefined();
    expect(movesIn(sent).length).toBeGreaterThan(0);
  });

  it('with the private list, dropped after a window: asked, then moved with the yes', () => {
    const { client, sent, dragged } = selectedView(4);
    client.moveMany(dragged, 'w3', 'after');
    expect(client.confirmAcross?.leaving).toEqual(['Vault']);
    expect(movesIn(sent)).toEqual([]);
    client.confirmAcross!.run();
    const moves = movesIn(sent);
    expect(moves.map((message) => message.type === 'move' && message.nodeId)).toContain('v');
    expect(moves.every((message) => 'leave' in message && message.leave)).toBe(true);
  });

  it('with the private windows, copied after a window: asked', () => {
    const { client, sent, dragged } = selectedView(5);
    client.copyMany(dragged, 'w3', 'after');
    expect(client.confirmAcross).toMatchObject({
      leaving: ['Vault'],
      leavingPrivateWindows: true,
      copy: true,
    });
    expect(movesIn(sent)).toEqual([]);
  });

  it('with the private windows, moved after a window: asked, they reopen', () => {
    const { client, sent, dragged } = selectedView(5);
    client.moveMany(dragged, 'w3', 'after');
    expect(client.confirmAcross).toMatchObject({
      reload: true,
      leaving: ['Vault'],
      leavingPrivateWindows: true,
    });
    expect(movesIn(sent)).toEqual([]);
  });

  it('merging the selected windows: asked before the private list is left', () => {
    const { client, sent, dragged } = selectedView(4);
    client.mergeWindows(dragged);
    expect(client.confirmAcross?.leaving).toEqual(['Vault']);
    expect(sent).toEqual([]);
  });
});
