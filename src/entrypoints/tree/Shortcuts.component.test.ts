/**
 * The shortcut lists of the help and the settings: the browser-wide ones as the browser has
 * them set, "not set" too, and nothing claimed when the browser does not say.
 */
import { render, screen, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import Shortcuts from './Shortcuts.svelte';

describe('the keyboard shortcuts', () => {
  beforeEach(() => fakeBrowser.reset());

  it('lists the browser-wide keys as set, "not set" too, and the in-tree keys apart', async () => {
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([
      { name: 'open-tree', shortcut: 'Alt+Shift+Q' },
      { name: 'new-tab-other', shortcut: '' },
      // The typing knows only the callback form of getAll.
    ] as never);
    render(Shortcuts);
    const table = await screen.findByTestId('browser-shortcuts');
    const rows = within(table).getAllByRole('row');
    const cells = rows.map((row) =>
      [...row.querySelectorAll('td')].map((cell) => cell.textContent?.replace(/\s+/g, '')),
    );
    expect(cells).toEqual([
      [`Alt+${t.shortcuts.keys.shift}+Q`, t.shortcuts.commands['open-tree']!.replace(/\s+/g, '')],
      [
        t.shortcuts.notSet.replace(/\s+/g, ''),
        t.shortcuts.commands['new-tab-other']!.replace(/\s+/g, ''),
      ],
    ]);
    expect(screen.getByRole('heading', { name: t.shortcuts.treeHeading })).toBeTruthy();
    expect(screen.getByText(t.shortcuts.previousNext)).toBeTruthy();
  });

  it('says it does not know when the browser does not answer', async () => {
    vi.spyOn(fakeBrowser.commands, 'getAll').mockRejectedValue(new Error('no'));
    render(Shortcuts, { heading: 'h4' });
    expect(await screen.findByText(t.shortcuts.browserUnknown)).toBeTruthy();
    expect(screen.queryByTestId('browser-shortcuts')).toBeNull();
    expect(
      screen.getByRole('heading', { level: 4, name: t.shortcuts.browserHeading }),
    ).toBeTruthy();
  });
});
