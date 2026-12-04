import { screen, waitFor } from '@testing-library/svelte';
import { expect } from 'vitest';

/**
 * Status messages go to a live region that is in the page before its text arrives: a region
 * inserted together with its text is often not read by screen readers.
 *
 * Usage: `const regions = liveRegions();` before the action, then
 * `await expectAnnounced(regions, 'Taken over.')` after it.
 */
export function liveRegions(): Element[] {
  return [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')];
}

/** The text arrived (waits for it) inside one of the regions that were there before. */
export async function expectAnnounced(before: Element[], text: string | RegExp): Promise<void> {
  const shown = await waitFor(() => screen.getByText(text));
  const region = shown.closest('[role="status"], [role="alert"], [aria-live]');
  expect(region, `“${String(text)}” is not in a live region`).not.toBeNull();
  expect(before.includes(region!), `the live region of “${String(text)}” came with it`).toBe(true);
}
