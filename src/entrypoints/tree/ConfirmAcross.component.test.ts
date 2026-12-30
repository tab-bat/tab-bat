/**
 * The question before entries cross between private and normal windows or leave a private
 * list, rendered as the user sees it: which reasons it names, and which "do not ask again"
 * it switches off.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { privateLeaveNoAskSetting, privateMoveNoAskSetting } from '@/lib/settings';
import ConfirmAcross from './ConfirmAcross.svelte';
import { TreeClient, type MoveQuestion } from './tree-client.svelte';

/** A question as the client asks it, with a move that counts how often it ran. */
function question(fields: Partial<MoveQuestion>) {
  const run = vi.fn();
  const ask: MoveQuestion = {
    toPrivate: false,
    ephemeral: false,
    reload: false,
    keptNowhere: false,
    leaving: [],
    leavingPrivateWindows: false,
    copy: false,
    run,
    ...fields,
  };
  return { ask, run };
}

function show(ask: MoveQuestion) {
  const client = new TreeClient();
  client.confirmAcross = ask;
  render(ConfirmAcross, { client });
  return client;
}

/** Ticks "do not ask again". */
async function noAsk() {
  await fireEvent.click(screen.getByLabelText('Understood, do not ask again'));
}

describe('the question before a move between private and normal', () => {
  beforeEach(() => fakeBrowser.reset());

  it.each([
    ['into private windows', { toPrivate: true, reload: true }],
    ['kept nowhere', { keptNowhere: true }],
    ['out of a private list', { leaving: ['Vault'] }],
    ['out of the private windows', { leavingPrivateWindows: true }],
  ])('%s: opens on Cancel, so a held or repeated Enter does not answer yes', async (_, fields) => {
    const { ask, run } = question(fields);
    show(ask);
    await tick();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    // What the browser does with Enter on the focused button: a click.
    await fireEvent.click(document.activeElement as HTMLElement);
    expect(run).not.toHaveBeenCalled();
  });

  it('into private windows: says the tabs reload; "do not ask again" ends only that question', async () => {
    const { ask, run } = question({ toPrivate: true, reload: true, ephemeral: true });
    const client = show(ask);
    expect(screen.getByRole('heading').textContent).toBe('Move into private windows?');
    await noAsk();
    await fireEvent.click(screen.getByRole('button', { name: 'Move and reload' }));
    expect(run).toHaveBeenCalledOnce();
    expect(client.confirmAcross).toBeUndefined();
    expect(await privateMoveNoAskSetting.getValue()).toBe(true);
    expect(await privateLeaveNoAskSetting.getValue()).toBe(false);
  });

  it('out of a private list: names the lists; "do not ask again" ends only that question', async () => {
    const { ask, run } = question({ leaving: ['Vault', 'Diary'] });
    show(ask);
    expect(screen.getByRole('heading').textContent).toBe('Move out of a private list?');
    expect(document.body.textContent).toContain('“Vault”, “Diary”');
    await noAsk();
    await fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    expect(run).toHaveBeenCalledOnce();
    expect(await privateLeaveNoAskSetting.getValue()).toBe(true);
    expect(await privateMoveNoAskSetting.getValue()).toBe(false);
  });

  it('with a tab that is there already: both in one, three ways out, the focus on Cancel', async () => {
    const already = {
      title: 'Already in “Reading”',
      text: 'It is saved there.',
      details: ['Here: a#1', 'There: a#2'],
      anyway: 'Move anyway',
      older: 'Close this tab',
    };
    for (const [name, choice] of [
      ['Move anyway', 'anyway'],
      ['Close this tab', 'older'],
    ] as const) {
      const { ask, run } = question({ leavingPrivateWindows: true, already });
      const client = show(ask);
      await tick();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.getByText(/It is saved there/)).toBeDefined();
      expect(screen.getByText(/There: a#2/)).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Move' })).toBeNull();
      await fireEvent.click(screen.getByRole('button', { name }));
      expect(run).toHaveBeenCalledExactlyOnceWith(choice);
      expect(client.confirmAcross).toBeUndefined();
      cleanup();
    }
  });

  it('the second click of a double-click that opened it answers nothing', async () => {
    const { ask, run } = question({ leavingPrivateWindows: true });
    show(ask);
    const yes = screen.getByRole('button', { name: 'Move' });
    await fireEvent.click(yes, { detail: 2 });
    expect(run).not.toHaveBeenCalled();
    await fireEvent.click(yes, { detail: 1 });
    expect(run).toHaveBeenCalledOnce();
  });

  it('several reasons at once: each is said, and "do not ask again" ends both', async () => {
    const { ask } = question({
      keptNowhere: true,
      leaving: ['Vault'],
      leavingPrivateWindows: false,
    });
    show(ask);
    expect(screen.getByRole('heading').textContent).toBe('Move into the private windows?');
    expect(document.body.textContent).toContain('The private windows are never saved');
    expect(document.body.textContent).toContain('“Vault”');
    await noAsk();
    await fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    expect(await privateMoveNoAskSetting.getValue()).toBe(true);
    expect(await privateLeaveNoAskSetting.getValue()).toBe(true);
  });

  it('a copy out of the private windows asks to copy', async () => {
    const { ask, run } = question({ leavingPrivateWindows: true, copy: true });
    show(ask);
    expect(screen.getByRole('heading').textContent).toBe('Copy out of a private list?');
    await fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(run).toHaveBeenCalledOnce();
    expect(await privateLeaveNoAskSetting.getValue()).toBe(false);
  });

  it('cancelled: nothing moves and nothing is switched off, also with the box ticked', async () => {
    const { ask, run } = question({ toPrivate: true, reload: true });
    const client = show(ask);
    await noAsk();
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(run).not.toHaveBeenCalled();
    expect(client.confirmAcross).toBeUndefined();
    expect(await privateMoveNoAskSetting.getValue()).toBe(false);
  });

  it('Escape is Cancel', async () => {
    const { ask, run } = question({ leaving: ['Vault'] });
    show(ask);
    const dialog = document.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    await fireEvent(dialog, new Event('cancel'));
    expect(run).not.toHaveBeenCalled();
    expect(dialog.open).toBe(false);
  });

  it('the next question starts with the box empty again', async () => {
    const first = question({ leaving: ['Vault'] });
    const client = show(first.ask);
    await noAsk();
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    client.confirmAcross = question({ leaving: ['Vault'] }).ask;
    await vi.waitFor(() => expect(document.querySelector('dialog')!.open).toBe(true));
    const box = screen.getByLabelText<HTMLInputElement>('Understood, do not ask again');
    expect(box.checked).toBe(false);
  });
});
