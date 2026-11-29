/**
 * Settings in from a file: the preview, and what "Take over" writes and says. The changes are
 * those against the values as they are when taking over, and "Taken over." comes only after
 * they are written.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { makeSettingsFile } from '@/lib/portable-settings';
import SettingsIn from './SettingsIn.svelte';

/** How long reading the storage takes; 0 as usual, more for a slow computer. */
let readDelay = 0;

beforeEach(() => {
  fakeBrowser.reset();
  readDelay = 0;
  const local = fakeBrowser.storage.local;
  const get = local.get.bind(local);
  vi.spyOn(local, 'get').mockImplementation(((...args: Parameters<typeof get>) =>
    new Promise((done) => setTimeout(done, readDelay)).then(() =>
      get(...args),
    )) as typeof local.get);
});

afterEach(() => vi.restoreAllMocks());

async function choose(settings: Record<string, unknown>) {
  const text = JSON.stringify(await makeSettingsFile(settings));
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File([text], 'tab-bat-settings.json', { type: 'application/json' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await fireEvent.change(input);
}

describe('taking settings over from a file', () => {
  it('writes the changes and says so only after, also when the current values come late', async () => {
    readDelay = 150;
    render(SettingsIn);
    await choose({ motion: 'off', clickMode: 'single' });
    // As a test browser does: a click on the button as soon as it is there.
    await fireEvent.click(await screen.findByRole('button', { name: 'Take over' }));
    await screen.findByText('Taken over.', undefined, { timeout: 2000 });
    expect(await fakeBrowser.storage.local.get(['motion', 'clickMode'])).toEqual({
      motion: 'off',
      clickMode: 'single',
    });
  });

  it('shows the changes before taking over', async () => {
    render(SettingsIn);
    await choose({ motion: 'off' });
    await screen.findByText(/1 setting/);
    expect(screen.getByRole('button', { name: 'Take over' })).toBeTruthy();
  });

  it('a setting changed here to the same value since the preview: nothing is written', async () => {
    render(SettingsIn);
    await choose({ motion: 'off' });
    const button = await screen.findByRole('button', { name: 'Take over' });
    await fakeBrowser.storage.local.set({ motion: 'off' });
    const set = vi.spyOn(fakeBrowser.storage.local, 'set');
    await fireEvent.click(button);
    await screen.findByText('The settings are the same as here.');
    expect(screen.queryByText('Taken over.')).toBeNull();
    expect(set).not.toHaveBeenCalled();
  });

  it('a file read later replaces one still being compared', async () => {
    readDelay = 100;
    render(SettingsIn);
    await choose({ motion: 'off' });
    readDelay = 0;
    await choose({ clickMode: 'single' });
    await fireEvent.click(await screen.findByRole('button', { name: 'Take over' }));
    await screen.findByText('Taken over.');
    await new Promise((done) => setTimeout(done, 200));
    expect(await fakeBrowser.storage.local.get(['motion', 'clickMode'])).toEqual({
      clickMode: 'single',
    });
  });

  it('cancel also drops a file still being compared', async () => {
    render(SettingsIn);
    await choose({ motion: 'off' });
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    readDelay = 100;
    await choose({ clickMode: 'single' });
    await fireEvent.click(cancel);
    await new Promise((done) => setTimeout(done, 200));
    expect(screen.queryByRole('button', { name: 'Take over' })).toBeNull();
  });
});
