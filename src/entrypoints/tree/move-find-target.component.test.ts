/**
 * "Move ›" → "Find a target …" in the Tab-Bat window: the quick list opens for the entries,
 * and the target picked there (typed, then Enter) gets them, as the other targets of "Move ›"
 * do. The quick list closes after the pick.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import type { FromViewMessage, SentByView, ToViewMessage } from '@/lib/messages';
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
  /** A change of the tree, as the background sends it. */
  const patch = async (change: () => void, deletes: string[] = [], answers?: string) => {
    change();
    const upserts = [...tree.nodes.values()].map((node) => ({ ...node }));
    for (const listener of listeners) {
      listener({ type: 'patch', upserts, deletes, answers } as never);
    }
    await tick();
    await tick();
  };
  return { sent, tree, patch };
}

const focusedRow = () => document.activeElement?.closest<HTMLElement>('.row')?.dataset.id;
const main = (id: string) => document.querySelector<HTMLElement>(`.row[data-id="${id}"] .main`)!;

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
      { type: 'move-to-target', nodeIds: ['a'], targetId: 's', ask: expect.any(String) },
    ]);
    expect(screen.queryByRole('combobox')).toBe(null);
  });
});

describe('the focus after an entry of the menu', () => {
  /** "Move ›" → "Find a target …" on the tab a, whose row has the focus. */
  async function pickTarget() {
    main('a').focus();
    await fireEvent.contextMenu(document.querySelector('.row[data-id="a"]')!);
    await fireEvent.click(screen.getByRole('menuitem', { name: t.contextMenu.move }));
    await tick();
    await fireEvent.click(screen.getByRole('menuitem', { name: t.linkMenu.find }));
    return vi.waitFor(() => screen.getByRole<HTMLInputElement>('combobox'));
  }

  /** Archive picked as the target in the quick list. */
  async function pick(field: HTMLInputElement) {
    await fireEvent.input(field, { target: { value: 'Archive' } });
    await tick();
    await fireEvent.keyDown(field, { key: 'Enter' });
    await tick();
  }

  it('"Find a target …" is named by what it asks; Esc gives the focus back to the row', async () => {
    await treeView();
    const field = await pickTarget();
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole('dialog', { name: t.contextMenu.moveFindHeading(1) })).toContain(field);
    await fireEvent.keyDown(field, { key: 'Escape' });
    await vi.waitFor(() => expect(focusedRow()).toBe('a'));
  });

  /** An entry of the menu of the tab a; with the keys (a click without a press) or the mouse. */
  async function choose(name: string, { mouse = false } = {}) {
    main('a').focus();
    await fireEvent.contextMenu(document.querySelector('.row[data-id="a"]')!);
    await fireEvent.click(screen.getByRole('menuitem', { name }), { detail: mouse ? 1 : 0 });
    await tick();
    expect(focusedRow()).toBe('a');
  }
  const close = t.contextMenu.closeAndDelete;
  type View = Awaited<ReturnType<typeof treeView>>;
  /** The `ask` of the last message that has one. */
  const asked = ({ sent }: View) => (sent as SentByView[]).findLast((m) => m.ask)?.ask;
  /** The tab a goes; `answers`: as the change asked for under it. */
  const goes = ({ tree, patch }: View, answers?: string) =>
    patch(
      () => {
        tree.nodes.delete('a');
        const office = tree.nodes.get('o')!;
        office.children = office.children.filter((id) => id !== 'a');
      },
      ['a'],
      answers,
    );
  const selected = () =>
    [...document.querySelectorAll<HTMLElement>('.row.selected')].map((row) => row.dataset.id);
  /** Nothing has the focus, and no row that the user did not choose is selected. */
  const left = () => {
    expect(document.activeElement).toBe(document.body);
    expect(selected()).toEqual([]);
  };
  const setScroll = (y: number) =>
    Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
  afterEach(() => {
    vi.useRealTimers();
    setScroll(0);
  });

  it('the row deleted from the menu by keys: the next row has it; by the mouse, none', async () => {
    const view = await treeView();
    await choose(close);
    await goes(view, asked(view));
    expect(focusedRow()).toBe('s');
    expect(selected()).toEqual(['s']);
    cleanup();
    const other = await treeView();
    await choose(close, { mouse: true });
    expect(asked(other)).toBeUndefined();
    await goes(other);
    left();
  });

  it('an entry that changes nothing: a later change from elsewhere takes no other row', async () => {
    const view = await treeView();
    await choose(t.contextMenu.copyAddress);
    // Sends something, but neither moves nor deletes.
    await choose(t.contextMenu.pin);
    expect(view.sent.map((m) => m.type)).toContain('set-pinned');
    expect(asked(view)).toBeUndefined();
    await goes(view);
    left();
  });

  it('a change from elsewhere before the one asked for takes no other row, nor that one later', async () => {
    const view = await treeView();
    await choose(close);
    await goes(view);
    left();
    await goes(view, asked(view));
    left();
  });

  it('another change in between does not use up the wait, the one asked for does', async () => {
    const view = await treeView();
    await pick(await pickTarget());
    const ask = asked(view);
    // Something else changes: the row is there, and nothing is selected for it.
    await view.patch(() => undefined);
    expect(focusedRow()).toBe('a');
    await view.patch(() => undefined, [], ask);
    // Moved, and seen: what takes the row away now is not this.
    await goes(view, ask);
    left();
  });

  it.each<[string, () => unknown]>([
    ['a scroll, also by the scrollbar', () => setScroll(40)],
    ['a key in the tree', () => fireEvent.keyDown(main('a'), { key: 'Shift' })],
    ['a press in the tree', () => fireEvent.pointerDown(document.querySelector('main')!)],
    ['the window losing the focus', () => fireEvent.blur(window)],
    ['a few seconds', () => vi.setSystemTime(Date.now() + 6000)],
  ])('%s ends the wait for the change', async (_, goOn) => {
    const view = await treeView();
    await choose(close);
    const ask = asked(view);
    expect(ask).toBeDefined();
    vi.useFakeTimers({ toFake: ['Date'] });
    await goOn();
    await goes(view, ask);
    left();
  });

  describe('a change from elsewhere that takes the row out of the page and puts it back', () => {
    /** The row loses the focus as the browser does it, before the list is drawn again. */
    async function moved(between: () => void = () => undefined) {
      const view = await treeView();
      main('a').focus();
      const focus = vi.spyOn(HTMLElement.prototype, 'focus');
      const changed = view.patch(() => undefined);
      (document.activeElement as HTMLElement).blur();
      between();
      await changed;
      return focus;
    }

    it('gives the focus back without moving the view', async () => {
      const focus = await moved();
      expect(focusedRow()).toBe('a');
      expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    });

    it('leaves the focus where the user put it meanwhile', async () => {
      const search = () => document.querySelector<HTMLInputElement>('.search input')!;
      await moved(() => search().focus());
      expect(document.activeElement).toBe(search());
    });

    it('not once the keyboard is on another row', async () => {
      await moved(() => {
        main('s').focus();
        main('s').blur();
      });
      expect(focusedRow()).toBeUndefined();
    });

    it('shows no mark of the keyboard that was not there', async () => {
      const matches = HTMLElement.prototype.matches;
      let visible = false;
      vi.spyOn(HTMLElement.prototype, 'matches').mockImplementation(function (
        this: HTMLElement,
        selector: string,
      ) {
        return selector === ':focus-visible' ? visible : matches.call(this, selector);
      });
      await moved(() => (visible = true));
      expect(focusedRow()).toBe('a');
      expect(document.querySelector('.row.focused')).toBe(null);
    });
  });

  it('the target picked: the row has the focus before a question opens', async () => {
    const view = await treeView();
    const field = await pickTarget();
    let before: string | undefined;
    const post = view.sent.push.bind(view.sent);
    view.sent.push = (...messages) => {
      before ??= focusedRow();
      return post(...messages);
    };
    await pick(field);
    expect(before).toBe('a');
    // The move is still the one the keyboard follows.
    expect(asked(view)).toBeDefined();
  });
});
