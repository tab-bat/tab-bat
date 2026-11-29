/**
 * The marks outside the settings page, and the keys of the commands for the hints.
 */
import { render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import AtHeading from './AtHeading.svelte';

describe('marks without the settings page', () => {
  it('a section that says it at its heading shows its settings as they are', () => {
    const children = createRawSnippet(() => ({ render: () => '<p>Inside</p>' }));
    render(AtHeading, { props: { children } });
    expect(screen.getByText('Inside')).toBeTruthy();
  });
});

describe('the keys bound to the commands', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('are read once, again when the page comes to the front', async () => {
    const getAll = vi
      .spyOn(fakeBrowser.commands, 'getAll')
      .mockResolvedValue([{ name: 'quick-list', shortcut: 'Alt+Shift+F' }] as never);
    const { boundKeys, readBoundKeys } = await import('../parts/command-keys.svelte');
    readBoundKeys();
    readBoundKeys();
    await vi.waitFor(() => expect(boundKeys.keys).toEqual({ 'quick-list': 'Alt+Shift+F' }));
    expect(getAll).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('focus'));
    expect(getAll).toHaveBeenCalledTimes(2);
  });

  it('stay unknown when the browser does not tell them', async () => {
    vi.spyOn(fakeBrowser.commands, 'getAll').mockRejectedValue(new Error('no'));
    const { boundKeys, readBoundKeys } = await import('../parts/command-keys.svelte');
    readBoundKeys();
    await new Promise((done) => setTimeout(done, 10));
    expect(boundKeys.keys).toBeUndefined();
  });

  it('stay unknown in a browser without commands', async () => {
    const commands = fakeBrowser.commands;
    Object.assign(fakeBrowser, { commands: undefined });
    try {
      const { boundKeys, readBoundKeys } = await import('../parts/command-keys.svelte');
      readBoundKeys();
      expect(boundKeys.keys).toBeUndefined();
    } finally {
      Object.assign(fakeBrowser, { commands });
    }
  });
});
