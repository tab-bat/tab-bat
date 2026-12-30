/**
 * The popup of the toolbar button: the window in front with the button that closes and keeps
 * it, "This tab" with its entries, the targets to move the tab to or add a copy at, and the way
 * back with the keys. What was shown is what is meant; a question that is not answered with yes
 * sends no yes.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import { listId, TestTree } from '@/lib/tree/test-tree';
import { PRIVATE_LIST, type NodeId, type TabNode } from '@/lib/tree/types';
import App from './App.svelte';

const VAULT = listId('vault');

/** Office (7, tab 70 in front), Queue (8, tab by tab), private (9), a private list's (10). */
function world(): TestTree {
  const tree = new TestTree();
  tree.window('office', { name: 'Office', chromeWindowId: 7 });
  tree.tab('story', 'office', { chromeTabId: 70, title: 'A story', active: true });
  tree.window('queue', { name: 'Queue', chromeWindowId: 8, nextOnClose: 'order' });
  tree.tab('item', 'queue', { chromeTabId: 80, title: 'An item', active: true });
  tree.window('secret', { chromeWindowId: 9, listId: PRIVATE_LIST });
  tree.tab('gift', 'secret', { chromeTabId: 90, title: 'Gifts', active: true });
  tree.window('vaulted', { name: 'Vaulted', chromeWindowId: 10, listId: VAULT });
  tree.tab('kept', 'vaulted', { chromeTabId: 100, title: 'Kept', active: true });
  tree.window('trip', { name: 'Trip', favoriteAt: 1 });
  tree.group('bake', 'trip', { title: 'Baking' });
  tree.tab('cake', 'bake', { title: 'Cake' });
  return tree;
}

/** The popup of a browser window behind a fake background. */
async function popup(windowId = 7, tabId = windowId * 10, tree = world()) {
  const sent: FromViewMessage[] = [];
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
  vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([{ id: tabId, windowId }] as never);
  render(App);
  await tick();
  const tell = (message: ToViewMessage) => {
    for (const listener of listeners) listener(message);
  };
  const snapshot = () => tell({ type: 'snapshot', nodes: [...tree.nodes.values()] });
  snapshot();
  await vi.waitFor(() => expect(search()).toBeTruthy());
  await tick();
  sent.length = 0;
  return {
    tree,
    sent,
    tell,
    snapshot,
    /** The background goes away; the view connects again a moment later. */
    disconnect: () => {
      for (const listener of ended) listener();
    },
  };
}

const search = () => document.querySelector<HTMLInputElement>('input[type="search"]')!;
const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const thisTab = () => screen.getByRole('button', { name: /^This tab/ });
const entries = () =>
  [...screen.getByRole('group', { name: 'This tab' }).querySelectorAll('button')].map((b) =>
    b.textContent.trim(),
  );
const options = () =>
  [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent!.trim());
const focused = () => document.activeElement?.textContent?.trim();

/** Opens the targets and picks one; the message that went. */
async function pick(p: Awaited<ReturnType<typeof popup>>, entry: RegExp, target: RegExp) {
  await fireEvent.click(thisTab());
  await press(entry);
  await fireEvent.click(screen.getAllByRole('option', { name: target })[0]!);
  const message = p.sent.find((m) => m.type === 'tab-to-target');
  if (message?.type !== 'tab-to-target') throw new Error('nothing was asked');
  return message;
}

let close: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  fakeBrowser.reset();
  close = vi.spyOn(window, 'close').mockImplementation(() => undefined);
  await fakeBrowser.storage.local.set({
    language: 'en',
    lists: [
      { id: 'main', name: 'Main' },
      { id: VAULT, name: 'Vault', private: true, openPrivately: true },
    ],
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('the window at the top of the popup', () => {
  it('its X closes the window and keeps it, and says so in full', async () => {
    const { sent } = await popup();
    const x = screen.getByRole('button', { name: 'Close this window and keep it' });
    expect(x.title).toBe('Close this window and keep it');
    await fireEvent.click(x);
    expect(sent).toEqual([{ type: 'save-close', nodeId: 'office' }]);
    await vi.waitFor(() => expect(close).toHaveBeenCalled());
  });

  it('a private window has no X, star or list, but the sign of a private one', async () => {
    await popup(9);
    expect(button('Close this window and keep it')).toBe(null);
    expect(document.querySelector('.popup > .current .star')).toBe(null);
    expect(screen.getByRole('img', { name: 'Private window' })).toBeTruthy();
  });

  it('a window of a private list is kept, so it has the X', async () => {
    await popup(10);
    expect(button('Close this window and keep it')).not.toBe(null);
    expect(screen.queryByRole('img', { name: 'Private window' })).toBe(null);
  });
});

describe('"This tab" in the popup', () => {
  it('starts closed under the tab’s title, with the focus in the search', async () => {
    await popup();
    expect(document.activeElement).toBe(search());
    expect(thisTab().getAttribute('aria-expanded')).toBe('false');
    expect(thisTab().textContent).toContain('A story');
    await fireEvent.click(thisTab());
    expect(thisTab().getAttribute('aria-expanded')).toBe('true');
    expect(entries()).toEqual(['Move to ›', 'Add a copy to ›', 'Close and keep']);
  });

  it('tab by tab, deleting without the next one comes last', async () => {
    const { sent } = await popup(8);
    await fireEvent.click(thisTab());
    expect(entries().at(-1)).toBe('Delete without opening the next');
    await press('Delete without opening the next');
    expect(sent).toEqual([{ type: 'delete', nodeId: 'item', skipNext: true }]);
  });

  it('closes and keeps the tab; not in a private window, which is never kept', async () => {
    const { sent } = await popup();
    await fireEvent.click(thisTab());
    await press('Close and keep');
    expect(sent).toEqual([{ type: 'save-close', nodeId: 'story' }]);
    cleanup();
    await popup(9);
    await fireEvent.click(thisTab());
    expect(entries()).toEqual(['Move to ›', 'Add a copy to ›']);
  });

  it('is not there for a window Tab-Bat does not know', async () => {
    await popup(55, 550);
    expect(button(/^This tab/)).toBe(null);
    expect(button('Close this window and keep it')).toBe(null);
  });

  it('Esc goes one step back at a time, with the focus where it came from', async () => {
    await popup();
    await fireEvent.click(thisTab());
    await press(/^Add a copy to/);
    const field = screen.getByRole('combobox', { name: 'Find a target' });
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole('region', { name: 'Add a copy to' })).toBeTruthy();
    // First the search, then the targets, then "This tab"; the popup stays.
    await fireEvent.input(field, { target: { value: 'trip' } });
    await fireEvent.keyDown(field, { key: 'Escape' });
    expect((field as HTMLInputElement).value).toBe('');
    await fireEvent.keyDown(field, { key: 'Escape' });
    await vi.waitFor(() => expect(focused()).toBe('Add a copy to ›'));
    const esc = await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    // Taken: the browser would close the popup otherwise.
    expect(esc).toBe(false);
    expect(document.activeElement).toBe(thisTab());
    expect(thisTab().getAttribute('aria-expanded')).toBe('false');
    expect(close).not.toHaveBeenCalled();
  });

  it('a double click does it once, and hits nothing that moves up to the pointer', async () => {
    const p = await popup();
    await fireEvent.click(thisTab());
    await fireEvent.click(screen.getByRole('button', { name: 'Close and keep' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Close and keep' }));
    // The tab is closed: the lists are where its entries were.
    p.tell({ type: 'patch', upserts: [], deletes: ['story'] });
    await tick();
    await fireEvent.click(screen.getAllByRole('option', { name: /^Queue/ })[0]!);
    await fireEvent.click(screen.getByRole('button', { name: 'Close this window and keep it' }));
    await fireEvent.keyDown(search(), { key: 'Enter' });
    expect(p.sent).toEqual([{ type: 'save-close', nodeId: 'story' }]);
  });

  it('Enter held down presses nothing that the first press opened', async () => {
    const p = await popup();
    await fireEvent.click(thisTab());
    // The browser clicks a button for each keydown that is let through.
    const held = await fireEvent.keyDown(thisTab(), { key: 'Enter', repeat: true });
    expect(held).toBe(false);
    await press(/^Move to/);
    await fireEvent.keyDown(search(), { key: 'Enter', repeat: true });
    expect(p.sent).toEqual([]);
    await fireEvent.keyDown(search(), { key: 'Enter' });
    expect(p.sent.map((m) => m.type)).toEqual(['tab-to-target']);
  });

  it('"Back" leads to the entry it was opened from', async () => {
    await popup();
    await fireEvent.click(thisTab());
    await press(/^Move to/);
    await press('Back');
    await vi.waitFor(() => expect(focused()).toBe('Move to ›'));
  });
});

describe('the buttons for a window worked tab by tab', () => {
  const KEEP = /^Close and keep, open the next/;
  const STAY = 'Open the next, leave this one open';
  /** Queue (8) with two saved tabs behind the open one, and `change` made to it. */
  const queue = (change: (tree: TestTree) => void = () => undefined) => {
    const tree = world();
    tree.tab('second', 'queue', { title: 'A second item' });
    tree.tab('third', 'queue', { title: 'A third item' });
    change(tree);
    return tree;
  };
  const set = (tree: TestTree, id: NodeId, change: object) =>
    tree.nodes.set(id, { ...tree.nodes.get(id)!, ...change } as never);
  const lead = () => screen.getByRole('group', { name: /^Tab by tab/ }).querySelector('p')!;
  const said = () => lead().textContent.replace(/\s+/g, ' ').trim();
  const gray = (name: string | RegExp) =>
    screen.getByRole('button', { name }).getAttribute('aria-disabled') === 'true';

  it('names the next tab, and each button says what to do with it once', async () => {
    const p = await popup(8, 80, queue());
    expect(said()).toBe('Tab by tab, next: A second item');
    // Cut there, so it can be read in full with the pointer.
    expect(lead().title).toBe(`A second item\n${(p.tree.nodes.get('second') as TabNode).url}`);
    await press(KEEP);
    await fireEvent.click(screen.getByRole('button', { name: KEEP }));
    await press(STAY);
    expect(p.sent).toEqual([{ type: 'step-on', nodeId: 'item', close: true, next: 'second' }]);
    await vi.waitFor(() => expect(close).toHaveBeenCalled());
    cleanup();
    const other = await popup(8, 80, queue());
    await press(STAY);
    expect(other.sent).toEqual([{ type: 'step-on', nodeId: 'item', close: false, next: 'second' }]);
  });

  it('the line follows the queue while the popup is open, and what it names is sent', async () => {
    const p = await popup(8, 80, queue());
    const third = { ...p.tree.nodes.get('third')!, queueOrder: 1 } as never;
    p.tell({ type: 'patch', upserts: [third], deletes: [] });
    await vi.waitFor(() => expect(said()).toBe('Tab by tab, next: A third item'));
    await press(STAY);
    expect(p.sent).toEqual([{ type: 'step-on', nodeId: 'item', close: false, next: 'third' }]);
  });

  it('at random it says so and names none', async () => {
    const random = queue((tree) => set(tree, 'queue', { nextOnClose: 'random' }));
    const p = await popup(8, 80, random);
    expect(said()).toBe('Tab by tab, next: at random');
    await press(KEEP);
    expect(p.sent).toEqual([{ type: 'step-on', nodeId: 'item', close: true }]);
  });

  it('without a next tab both are gray and do nothing, and the line says why', async () => {
    const p = await popup(8);
    expect(said()).toBe('Tab by tab: no other saved tab');
    for (const name of [KEEP, STAY]) {
      expect(gray(name)).toBe(true);
      await press(name);
    }
    expect(p.sent).toEqual([]);
    expect(close).not.toHaveBeenCalled();
  });

  it('on a tab that opens with the window only the first is gray, with the reason', async () => {
    for (const [change, reason] of [
      [{ pinned: true }, 'Pinned tabs stay open'],
      [{ startTab: true }, 'Tabs marked “Open with the window” stay open'],
    ] as const) {
      const p = await popup(
        8,
        80,
        queue((tree) => set(tree, 'item', change)),
      );
      const keep = screen.getByRole('button', { name: KEEP });
      expect(gray(KEEP)).toBe(true);
      expect(document.getElementById('step-on-reason')?.textContent).toBe(reason);
      expect(keep.getAttribute('aria-describedby')).toContain('step-on-reason');
      await fireEvent.click(keep);
      expect(p.sent).toEqual([]);
      expect(gray(STAY)).toBe(false);
      cleanup();
    }
  });

  it('an empty new tab page: the first says that it only closes', async () => {
    await popup(
      8,
      80,
      queue((tree) => set(tree, 'item', { url: 'chrome://newtab/' })),
    );
    expect(button(KEEP)).toBe(null);
    expect(button('Close, open the next')).not.toBe(null);
  });

  it('a private window has only the one that leaves the tab open; other windows have none', async () => {
    const tree = world();
    set(tree, 'secret', { nextOnClose: 'order' });
    await popup(9, 90, tree);
    expect(button(KEEP)).toBe(null);
    expect(button(STAY)).not.toBe(null);
    cleanup();
    await popup(7);
    expect(screen.queryByRole('group', { name: /^Tab by tab/ })).toBe(null);
  });
});

describe('the targets in the popup', () => {
  it('moving leaves out the tab’s own window; a copy may go there too', async () => {
    await popup();
    await fireEvent.click(thisTab());
    await press(/^Move to/);
    const move = options();
    expect(move.some((o) => o.startsWith('Office'))).toBe(false);
    expect(move.some((o) => o.startsWith('Queue'))).toBe(true);
    // A group below its window, named with it for a screen reader.
    expect(screen.getByRole('option', { name: /^Baking · Trip/ })).toBeTruthy();
    await fireEvent.input(search(), { target: { value: 'office' } });
    expect(options()).toEqual([]);
    await press('Back');
    await vi.waitFor(() => expect(focused()).toBe('Move to ›'));
    await press(/^Add a copy to/);
    expect(options().some((o) => o.startsWith('Office'))).toBe(true);
  });

  it('means the tab shown, by the browser’s id, and closes once it is under way', async () => {
    const p = await popup();
    const { token, ...message } = await pick(p, /^Move to/, /^Queue/);
    expect(message).toEqual({ type: 'tab-to-target', tabId: 70, targetId: 'queue' });
    expect(close).not.toHaveBeenCalled();
    p.tell({ type: 'link', token, added: true });
    await vi.waitFor(() => expect(close).toHaveBeenCalled());
  });

  it('a double click picks once, also when the first is under way already', async () => {
    const p = await popup();
    const asked = () => p.sent.filter((m) => m.type === 'tab-to-target');
    const { token } = await pick(p, /^Add a copy to/, /^Queue/);
    const target = () => screen.getAllByRole('option', { name: /^Queue/ })[0]!;
    await fireEvent.click(target());
    expect(asked()).toHaveLength(1);
    p.tell({ type: 'link', token, added: true });
    p.tell({ type: 'done' });
    await tick();
    await fireEvent.click(target());
    expect(asked()).toHaveLength(1);
  });

  it('picks again after a refusal, a "Cancel" and an answer lost with the background', async () => {
    const p = await popup(9);
    const asked = () => p.sent.filter((m) => m.type === 'tab-to-target');
    const again = async (count: number) => {
      await fireEvent.click(screen.getAllByRole('option', { name: /^Queue/ })[0]!);
      expect(asked()).toHaveLength(count);
      return asked().at(-1)!;
    };
    const { token } = await pick(p, /^Add a copy to/, /^Queue/);
    p.tell({ type: 'link', token });
    p.tell({ type: 'done' });
    await tick();
    // The question about a private page, answered with no.
    const second = await again(2);
    p.tell({
      type: 'link',
      token: second.token,
      link: {
        url: 'https://example.com/gift',
        title: 'Gifts',
        fromPrivate: {},
        ask: { targetId: 'queue', label: 'Queue' },
      },
    });
    p.tell({ type: 'done' });
    await vi.waitFor(() => expect(focused()).toBe('Cancel'));
    await fireEvent.click(document.activeElement!);
    await tick();
    // The question about many tabs, answered with no.
    const third = await again(3);
    p.tell({ type: 'confirm-open', count: 40, request: third });
    p.tell({ type: 'done' });
    await vi.waitFor(() => expect(document.querySelector('dialog[open]')).not.toBe(null));
    await fireEvent.click(document.querySelector<HTMLButtonElement>('dialog[open] .btn')!);
    // Never answered, as the background stopped.
    await again(4);
    p.disconnect();
    await vi.waitFor(() => expect(browser.runtime.connect).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    p.snapshot();
    await tick();
    await again(5);
  });

  it('the tab closed with its question open: that is a no, and it is said', async () => {
    const link = {
      url: 'https://example.com/gift',
      title: 'Gifts',
      fromPrivate: {},
      ask: { targetId: 'queue' as NodeId, label: 'Queue' },
    };
    for (const [entry, more] of [
      [/^Move to/, { nodeId: 'gift' as NodeId }],
      [/^Add a copy to/, {}],
    ] as const) {
      const p = await popup(9);
      const { token } = await pick(p, entry, /^Queue/);
      p.tell({ type: 'link', token, link: { ...link, ...more } });
      await vi.waitFor(() => expect(document.querySelector('dialog[open]')).not.toBe(null));
      p.tell({ type: 'patch', upserts: [], deletes: ['gift'] });
      await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBe(null));
      await vi.waitFor(() => expect(p.sent.at(-1)).toEqual({ type: 'link-cancel', token }));
      expect(document.body.textContent).toContain('This tab is no longer open.');
      cleanup();
    }
  });

  it('the tab closed with the question about many tabs open: the same', async () => {
    const p = await popup();
    const request = await pick(p, /^Move to/, /^Trip/);
    p.tell({ type: 'confirm-open', count: 40, request });
    await vi.waitFor(() => expect(document.querySelector('dialog[open]')).not.toBe(null));
    p.tell({ type: 'patch', upserts: [], deletes: ['story'] });
    await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBe(null));
    expect(p.sent).toHaveLength(1);
    expect(document.body.textContent).toContain('This tab is no longer open.');
  });

  it('a tab that closed because it was moved is not said to be gone', async () => {
    const p = await popup();
    const { token } = await pick(p, /^Move to/, /^Trip/);
    p.tell({ type: 'link', token, added: true });
    await tick();
    p.tell({ type: 'patch', upserts: [], deletes: ['story'] });
    await tick();
    expect(document.body.textContent).not.toContain('no longer open');
    await vi.waitFor(() => expect(close).toHaveBeenCalled());
  });

  it('stays and says why when it was refused', async () => {
    const p = await popup();
    const { token } = await pick(p, /^Add a copy to/, /^Queue/);
    p.tell({ type: 'notice', message: 'Only web pages.' });
    p.tell({ type: 'link', token });
    await vi.waitFor(() =>
      expect(
        screen
          .getAllByRole('status')
          .map((s) => s.textContent.trim())
          .join(''),
      ).toBe('Only web pages.'),
    );
    expect(close).not.toHaveBeenCalled();
  });

  it('asks in the popup before a private page is copied; "Cancel" is a no', async () => {
    const p = await popup(9);
    const { token } = await pick(p, /^Add a copy to/, /^Queue/);
    p.tell({
      type: 'link',
      token,
      link: {
        url: 'https://example.com/gift',
        title: 'Gifts',
        fromPrivate: {},
        ask: { targetId: 'queue', label: 'Queue' },
      },
    });
    await vi.waitFor(() => expect(document.querySelector('dialog[open]')).not.toBe(null));
    await vi.waitFor(() => expect(focused()).toBe('Cancel'));
    await fireEvent.click(document.activeElement!);
    await tick();
    expect(p.sent.at(-1)).toEqual({ type: 'link-cancel', token });
    expect(p.sent.some((m) => m.type === 'link-add')).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });

  it('asks before a tab leaves the private windows; the yes goes to the background', async () => {
    const p = await popup(9);
    const { token } = await pick(p, /^Move to/, /^Queue/);
    const link = {
      url: 'https://example.com/gift',
      title: 'Gifts',
      nodeId: 'gift' as NodeId,
      fromPrivate: {},
      ask: { targetId: 'queue' as NodeId, label: 'Queue' },
    };
    p.tell({ type: 'link', token, link });
    await vi.waitFor(() => expect(document.querySelector('dialog[open]')).not.toBe(null));
    await fireEvent.click(document.querySelector<HTMLButtonElement>('dialog[open] .btn-primary')!);
    expect(p.sent.at(-1)).toEqual({
      type: 'link-add',
      token,
      targetId: 'queue',
      confirmed: true,
      reopen: true,
      leave: true,
    });
  });

  it('a background that starts anew takes its question back: nothing is agreed to', async () => {
    const p = await popup(9);
    const { token } = await pick(p, /^Move to/, /^Queue/);
    p.tell({
      type: 'link',
      token,
      link: {
        url: 'https://example.com/gift',
        title: 'Gifts',
        nodeId: 'gift',
        fromPrivate: {},
        ask: { targetId: 'queue', label: 'Queue' },
      },
    });
    await vi.waitFor(() => expect(document.querySelector('dialog[open]')).not.toBe(null));
    p.disconnect();
    await vi.waitFor(() => expect(browser.runtime.connect).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    p.snapshot();
    await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBe(null));
    expect(document.body.textContent).toContain('Pick a target again.');
    expect(p.sent.some((m) => m.type === 'link-add')).toBe(false);
  });

  it('many tabs would open along: "Cancel" keeps the popup, the yes asks again', async () => {
    const p = await popup();
    const request = await pick(p, /^Move to/, /^Trip/);
    p.tell({ type: 'confirm-open', count: 40, request });
    await vi.waitFor(() => expect(document.querySelector('dialog[open]')).not.toBe(null));
    await fireEvent.click(document.querySelector<HTMLButtonElement>('dialog[open] .btn')!);
    await new Promise((done) => setTimeout(done, 400));
    expect(close).not.toHaveBeenCalled();
    // Picked again.
    p.sent.length = 0;
    await fireEvent.click(screen.getAllByRole('option', { name: /^Trip/ })[0]!);
    const again = p.sent.at(-1) as typeof request;
    expect(again).toMatchObject({ type: 'tab-to-target', targetId: request.targetId });
    p.tell({ type: 'confirm-open', count: 40, request: again });
    await vi.waitFor(() => expect(document.querySelector('dialog[open]')).not.toBe(null));
    const yes = document.querySelector<HTMLButtonElement>('dialog[open] .btn-primary')!;
    // The second click of a double-click on the target answers nothing.
    await fireEvent.click(yes, { detail: 2 });
    expect(p.sent.at(-1)).toEqual(again);
    await fireEvent.click(yes, { detail: 1 });
    expect(p.sent.at(-1)).toEqual({ ...again, confirmed: true });
    p.tell({ type: 'link', token: again.token, added: true });
    await vi.waitFor(() => expect(close).toHaveBeenCalled());
  });

  it('many tabs, asked after another question: a no forgets the tab that waits', async () => {
    const p = await popup(9);
    const { token } = await pick(p, /^Move to/, /^Queue/);
    const link = {
      url: 'https://example.com/gift',
      title: 'Gifts',
      nodeId: 'gift' as NodeId,
      fromPrivate: {},
      ask: { targetId: 'queue' as NodeId, label: 'Queue' },
    };
    p.tell({ type: 'link', token, link });
    await vi.waitFor(() => expect(document.querySelector('dialog[open]')).not.toBe(null));
    await fireEvent.click(document.querySelector<HTMLButtonElement>('dialog[open] .btn-primary')!);
    const answer = p.sent.at(-1)!;
    if (answer.type !== 'link-add') throw new Error('no answer');
    p.tell({ type: 'confirm-open', count: 40, request: answer });
    await vi.waitFor(() =>
      expect(document.getElementById('confirmopen-title')?.closest('dialog[open]')).toBeTruthy(),
    );
    await fireEvent.click(document.querySelector<HTMLButtonElement>('dialog[open] .btn')!);
    expect(p.sent.at(-1)).toEqual({ type: 'link-cancel', token });
    expect(close).not.toHaveBeenCalled();
  });

  it('the tab closed meanwhile: back to the lists, for no other tab', async () => {
    const p = await popup();
    await fireEvent.click(thisTab());
    await press(/^Move to/);
    p.tell({ type: 'patch', upserts: [], deletes: ['story'] });
    await vi.waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Find a window' })).toBeTruthy(),
    );
    expect(button(/^This tab/)).toBe(null);
  });
});

describe('"Show in Tab-Bat" in the popup', () => {
  it('names the tab in front, and its window for a tab not known yet', async () => {
    const { sent } = await popup();
    await press('In the Tab-Bat window');
    expect(sent).toEqual([{ type: 'show-in-tree', tabId: 70, nodeId: 'office' }]);
  });
});
