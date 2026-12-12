/**
 * The numbers in the tree's head: open/all windows and tabs, the open ones bold; a screen
 * reader and the tooltip get the same sentence, and the numbers follow the counts live.
 */
import { render } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '@/lib/i18n';
import TreeOverview from './TreeOverview.svelte';

afterEach(() => setLocale('en'));

describe('the numbers in the tree head', () => {
  it('shows open/all, reads and explains one sentence, and follows the counts', async () => {
    const counts = { openWindows: 4, openTabs: 23, windows: 25, tabs: 4233 };
    const { container, rerender } = render(TreeOverview, { counts, version: '1.5.0' });
    const head = container.querySelector('.overview') as HTMLElement;
    const shown = head.querySelector('.shown') as HTMLElement;
    expect(shown.textContent?.replace(/\s+/g, '')).toBe('4/2523/4,233');
    expect(shown.getAttribute('aria-hidden')).toBe('true');
    expect([...shown.querySelectorAll('.open')].map((e) => e.textContent)).toEqual(['4', '23']);
    expect(head.querySelector('.sr-only')?.textContent).toBe(
      '4 of 25 windows open, 23 of 4,233 tabs open',
    );
    expect(head.title).toBe('4 of 25 windows open, 23 of 4,233 tabs open\nTab-Bat 1.5.0');

    await rerender({ counts: { ...counts, openWindows: 0, openTabs: 0 }, version: '1.5.0' });
    flushSync();
    expect(shown.textContent?.replace(/\s+/g, '')).toBe('0/250/4,233');
    expect(head.querySelector('.sr-only')?.textContent).toBe(
      '0 of 25 windows open, 0 of 4,233 tabs open',
    );
  });

  it('writes the numbers in the language set', () => {
    setLocale('de');
    const counts = { openWindows: 1, openTabs: 1, windows: 1, tabs: 4233 };
    const { container } = render(TreeOverview, { counts, version: '1.5.0' });
    const head = container.querySelector('.overview') as HTMLElement;
    expect(head.querySelector('.shown')?.textContent?.replace(/\s+/g, '')).toBe('1/11/4.233');
    expect(head.title).toBe('1 von 1 Fenster offen, 1 von 4.233 Tabs offen\nTab-Bat 1.5.0');
  });
});
