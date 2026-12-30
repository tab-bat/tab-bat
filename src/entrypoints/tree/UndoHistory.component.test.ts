/**
 * The history of undo and redo beside the two buttons: a menu with the steps to undo above
 * the line "Now" and those to redo below it, each with how long ago; a click takes back every
 * step of its side up to and including it, as one message, and asks first for the private
 * lists any of them would take entries out of.
 */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { listId } from '@/lib/tree/test-tree';
import type { UndoHistory as History } from '@/lib/undo-history';
import { connectedView } from '@/test/view';
import AskDialog from '@/lib/ui/AskDialog.svelte';
import UndoHistory from './UndoHistory.svelte';

const VAULT = listId('vault');
const NOW = new Date('2026-12-08T12:00:00').getTime();
const MINUTE = 60_000;

const HISTORY: History = {
  undo: [
    { id: 'rename', label: 'Rename', at: NOW - 2 * MINUTE },
    { id: 'move', label: 'Move', at: NOW - 5 * MINUTE },
    { id: 'delete', label: 'Delete', at: NOW - 120 * MINUTE },
  ],
  redo: [{ id: 'close', label: 'Close', at: NOW - MINUTE }],
};

async function show(history: History = HISTORY, onEmptied?: () => void) {
  const view = connectedView(new Map());
  view.receive({ type: 'undo-state', ...history });
  render(UndoHistory, { client: view.client, onEmptied });
  render(AskDialog);
  await tick();
  return { ...view, button: screen.getByRole('button', { name: 'Undo history' }) };
}

const items = () => screen.queryAllByRole('menuitem');

describe('the undo history', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    localStorage.clear();
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
  });

  it('cannot be opened with nothing to undo or redo', async () => {
    const { button } = await show({ undo: [], redo: [] });
    expect(button).toHaveProperty('disabled', true);
  });

  it('a timeline: undo oldest first, the next right above "Now", redo below it, with how long ago', async () => {
    const { button } = await show();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    await fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('menu', { name: 'Undo history' });
    const order = [...menu.querySelectorAll('[role="menuitem"] .label, .now')].map(
      (el) => el.getAttribute('aria-label') ?? el.textContent,
    );
    expect(order).toEqual(['Delete', 'Move', 'Rename', 'Now', 'Close']);
    // "Older" above the oldest, for the eye only: the groups and "Now" say it to a screen reader.
    const older = menu.querySelector('.older')!;
    expect(older.textContent).toBe('Older');
    expect(older.getAttribute('aria-hidden')).toBe('true');
    expect(older.nextElementSibling?.querySelector('.label')?.textContent).toBe('Delete');
    expect(items()[2]!.textContent).toContain('2 minutes ago');
    expect(items()[0]!.textContent).toContain('2 hours ago');
    // Grouped for a screen reader, the redo side greyed.
    expect(screen.getByRole('group', { name: 'Steps to undo' })).toBeTruthy();
    expect(
      screen.getByRole('group', { name: 'Steps to redo' }).querySelector('.redo'),
    ).toBeTruthy();
    expect(items()[1]!.title).toBe('Undo 2 steps, up to this one\nMove');
    // How many are kept.
    expect(menu.getAttribute('aria-describedby')).toBe('undo-history-kept');
    expect(document.getElementById('undo-history-kept')?.textContent).toContain(
      'the last 30 steps to undo and to redo',
    );
    // Without private steps it looks as before: no tabs, not a word of private windows.
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(document.querySelector('.history-items')?.textContent).not.toMatch(/private/i);
  });

  it('a click takes back every step up to it as one message, and closes', async () => {
    const { button, sent } = await show();
    await fireEvent.click(button);
    await fireEvent.click(items()[0]!);
    expect(sent).toEqual([{ type: 'undo', through: 'delete' }]);
    expect(screen.queryByRole('menu')).toBeNull();
    await fireEvent.click(button);
    await fireEvent.click(items()[3]!);
    expect(sent.at(-1)).toEqual({ type: 'redo', through: 'close' });
  });

  it('keys: the step Undo takes next has the focus, arrows move, Enter takes, Escape closes', async () => {
    const { button, sent } = await show();
    button.focus();
    await fireEvent.click(button);
    await vi.waitFor(() => expect(document.activeElement).toBe(items()[2]));
    const menu = screen.getByRole('menu');
    await fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items()[1]);
    await fireEvent.keyDown(menu, { key: 'End' });
    // The last entry is "Clear history", after the steps.
    expect(document.activeElement).toBe(items()[4]);
    expect(items()[4]!.textContent?.trim()).toBe('Clear history');
    await fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(sent).toEqual([]);
  });

  it('asks once for the private lists of every step taken back; the yes names them', async () => {
    const { button, sent, client } = await show({
      undo: [
        { id: 'rename', label: 'Rename', at: NOW },
        { id: 'move', label: 'Move', at: NOW, leaves: [VAULT] },
      ],
      redo: [],
    });
    await fireEvent.click(button);
    // The next alone (right above "Now") leaves nothing: no question.
    await fireEvent.click(items()[1]!);
    expect(client.confirmAcross).toBeUndefined();
    expect(sent).toEqual([{ type: 'undo', through: 'rename' }]);
    await fireEvent.click(button);
    await fireEvent.click(items()[0]!);
    expect(client.confirmAcross?.verb).toBe('undo');
    expect(sent).toHaveLength(1);
    client.confirmAcross?.run();
    expect(sent.at(-1)).toEqual({ type: 'undo', leave: [VAULT], through: 'move' });
  });

  it('stays inside the window: one that would leave it on the left moves right', async () => {
    const { button } = await show();
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ left: -20 } as DOMRect);
    await fireEvent.click(button);
    rect.mockRestore();
    const panel = document.querySelector<HTMLElement>('.history-items')!;
    expect(panel.style.right).toBe('-28px');
  });

  it('is never wider than the page without its scrollbar', async () => {
    const { button } = await show();
    const width = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(234);
    await fireEvent.click(button);
    width.mockRestore();
    const panel = document.querySelector<HTMLElement>('.history-items')!;
    expect(panel.style.maxWidth).toBe('min(24rem, 218px)');
    expect(panel.style.minWidth).toBe('min(16rem, 218px)');
  });

  it('a step that arrives while it is open leaves the focus on its step, which then takes one more', async () => {
    const { button, sent, receive } = await show();
    button.focus();
    await fireEvent.click(button);
    await vi.waitFor(() => expect(document.activeElement).toBe(items()[2]));
    await fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowUp' });
    const move = items()[1]!;
    expect(document.activeElement).toBe(move);
    expect(move.textContent).toContain('Move');
    // Another view deletes something meanwhile: a new step to undo next.
    receive({
      type: 'undo-state',
      undo: [{ id: 'docsdeleted', label: '“Docs” deleted', at: NOW }, ...HISTORY.undo],
      redo: [],
    });
    await tick();
    expect(document.activeElement?.textContent).toContain('Move');
    await fireEvent.click(document.activeElement!);
    expect(sent).toEqual([{ type: 'undo', through: 'move' }]);
  });

  it('closes when the steps are forgotten meanwhile', async () => {
    const { button, receive } = await show();
    await fireEvent.click(button);
    expect(screen.getByRole('menu')).toBeTruthy();
    receive({ type: 'undo-state', undo: [], redo: [] });
    await tick();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('"Clear history" asks first, starting on Cancel; only the yes sends it', async () => {
    const { button, sent } = await show();
    button.focus();
    await fireEvent.click(button);
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Clear history' }));
    const dialog = await screen.findByRole('dialog', { name: 'Clear the undo history?' });
    expect(screen.queryByRole('menu')).toBeNull();
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    await vi.waitFor(() => expect(document.activeElement).toBe(cancel));
    expect(dialog.textContent).toContain('This cannot be undone.');
    await fireEvent.click(cancel);
    await tick();
    expect(sent).toEqual([]);
    expect(document.activeElement).toBe(button);

    await fireEvent.click(button);
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Clear history' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Clear history' }));
    await vi.waitFor(() => expect(sent).toEqual([{ type: 'clear-history' }]));
  });

  it('emptied while "Clear history" asks: the focus goes on to where it can be, not to the button', async () => {
    const onEmptied = vi.fn();
    const { button, receive } = await show(HISTORY, onEmptied);
    button.focus();
    await fireEvent.click(button);
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Clear history' }));
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    await vi.waitFor(() => expect(document.activeElement).toBe(cancel));
    receive({ type: 'undo-state', undo: [], redo: [] });
    await tick();
    expect(onEmptied).not.toHaveBeenCalled();
    await fireEvent.click(cancel);
    await vi.waitFor(() => expect(onEmptied).toHaveBeenCalledOnce());
  });

  it('emptied with the focus on it, the focus goes elsewhere; without it, nothing moves', async () => {
    const onEmptied = vi.fn();
    const { button, receive } = await show(HISTORY, onEmptied);
    receive({ type: 'undo-state', undo: [], redo: [] });
    await tick();
    expect(onEmptied).not.toHaveBeenCalled();
    receive({ type: 'undo-state', ...HISTORY });
    await tick();
    button.focus();
    receive({ type: 'undo-state', undo: [], redo: [] });
    await tick();
    expect(onEmptied).toHaveBeenCalledOnce();
  });
});

describe('with private steps', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    localStorage.clear();
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
  });

  const PRIVATE: History = {
    undo: [
      { id: 'p-move', label: 'Private move', at: NOW - MINUTE },
      { id: 'p-close', label: 'Private close', at: NOW - 3 * MINUTE },
    ],
    redo: [{ id: 'p-rename', label: 'Private rename', at: NOW }],
  };
  async function both({
    history = HISTORY,
    inPrivate = false,
  }: { history?: History; inPrivate?: boolean } = {}) {
    const view = await show(history);
    view.receive({ type: 'undo-state', ...history, private: PRIVATE });
    if (inPrivate) view.receive({ type: 'acted', area: 'private' });
    await tick();
    await fireEvent.click(view.button);
    await tick();
    return view;
  }
  const tab = (name: RegExp) => screen.getByRole('tab', { name });
  const shown = () => items().map((item) => item.querySelector('.label')?.textContent);
  const key = async (name: string, options: KeyboardEventInit = {}) => {
    await fireEvent.keyDown(document.activeElement!, { key: name, ...options });
    await tick();
    await tick();
  };
  const focused = () => document.activeElement?.textContent?.trim();

  it('two tabs outside the menu, the private one with all its steps counted', async () => {
    await both();
    const list = screen.getByRole('tablist', { name: 'Undo history' });
    expect(screen.getByRole('menu').contains(list)).toBe(false);
    expect(
      within(list)
        .getAllByRole('tab')
        .map((one) => one.textContent?.trim()),
    ).toEqual(['Normal', 'Private (3)']);
    const panel = screen.getByRole('tabpanel', { name: 'Normal' });
    expect(panel.contains(screen.getByRole('menu'))).toBe(true);
    expect(tab(/Private/).getAttribute('aria-controls')).toBe(panel.id);
  });

  it('opens with the history in use; a click on the other tab shows that one, with its own note', async () => {
    await both({ inPrivate: true });
    expect(tab(/Private/).getAttribute('aria-selected')).toBe('true');
    expect(shown().slice(0, 3)).toEqual(['Private close', 'Private move', 'Private rename']);
    expect(document.getElementById('undo-history-kept')?.textContent).toContain(
      'until the last private window closes',
    );
    await fireEvent.click(tab(/Normal/));
    await tick();
    expect(tab(/Normal/).getAttribute('aria-selected')).toBe('true');
    expect(shown().slice(0, 4)).toEqual(['Delete', 'Move', 'Rename', 'Close']);
    expect(document.getElementById('undo-history-kept')?.textContent).toContain(
      'until the browser closes',
    );
  });

  it('a step chosen in a tab is taken back in that history', async () => {
    const { sent } = await both();
    await fireEvent.click(tab(/Private/));
    await tick();
    await fireEvent.click(screen.getByRole('menuitem', { name: /Private close/ }));
    expect(sent).toEqual([{ type: 'undo', area: 'private', through: 'p-close' }]);
  });

  it('with the keys: arrows change the tab, on the tabs and in the menu; Shift+Tab reaches them', async () => {
    const { button } = await both();
    await vi.waitFor(() => expect(focused()).toContain('Rename'));
    await key('ArrowRight');
    expect(focused()).toContain('Private move');
    await key('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(tab(/Private/));
    // One tab is on the way of the Tab key, the other is reached with the arrows.
    expect([tab(/Normal/).tabIndex, tab(/Private/).tabIndex]).toEqual([-1, 0]);
    await key('ArrowLeft');
    expect(document.activeElement).toBe(tab(/Normal/));
    expect(shown()).toContain('Rename');
    await key('End');
    expect(document.activeElement).toBe(tab(/Private/));
    await key('ArrowDown');
    expect(focused()).toContain('Private move');
    await key('Tab', { shiftKey: true });
    await key('Escape');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('the one without steps says so, and has nothing to clear', async () => {
    await both({ history: { undo: [], redo: [] } });
    const [only, ...more] = items();
    expect(more).toEqual([]);
    expect(only!.textContent?.trim()).toBe('No steps');
    expect(only!.getAttribute('aria-disabled')).toBe('true');
    await vi.waitFor(() => expect(document.activeElement).toBe(only));
  });

  it('"Clear this history" asks about the one shown and clears only that', async () => {
    const { sent, button } = await both({ inPrivate: true });
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Clear this history' }));
    await screen.findByRole('dialog', { name: 'Clear the history of private windows?' });
    await fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
    await vi.waitFor(() => expect(sent).toEqual([{ type: 'clear-history', area: 'private' }]));

    await fireEvent.click(button);
    await fireEvent.click(tab(/Normal/));
    await tick();
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Clear this history' }));
    const dialog = await screen.findByRole('dialog', { name: 'Clear the undo history?' });
    expect(dialog.textContent).toContain('but not those of private windows');
    await fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
    await vi.waitFor(() => expect(sent.at(-1)).toEqual({ type: 'clear-history' }));
  });

  it('the last private window closes meanwhile: the menu closes, the focus is on its button', async () => {
    const { receive, button } = await both({ inPrivate: true });
    await vi.waitFor(() => expect(focused()).toContain('Private move'));
    receive({ type: 'undo-state', ...HISTORY });
    await tick();
    // Not the normal steps in their place: an Enter meant for a private one would hit them.
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('with the normal history shown it stays open then, without tabs', async () => {
    const { receive } = await both();
    await vi.waitFor(() => expect(focused()).toContain('Rename'));
    receive({ type: 'undo-state', ...HISTORY });
    await tick();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(shown().slice(0, 3)).toEqual(['Delete', 'Move', 'Rename']);
    expect(focused()).toContain('Rename');
  });
});
