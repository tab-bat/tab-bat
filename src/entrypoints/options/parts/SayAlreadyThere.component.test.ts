/** "Say when a tab is already in the target window": on by default, a click is stored. */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { sayAlreadyThereSetting } from '@/lib/settings';
import SayAlreadyThere from './SayAlreadyThere.svelte';

beforeEach(() => fakeBrowser.reset());

it('is on, and stores and follows a change', async () => {
  render(SayAlreadyThere);
  const box = screen.getByRole('checkbox') as HTMLInputElement;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(box.checked).toBe(true);
  await fireEvent.click(box);
  await vi.waitFor(async () => expect(await sayAlreadyThereSetting.getValue()).toBe(false));
  await sayAlreadyThereSetting.setValue(true);
  await vi.waitFor(() => expect(box.checked).toBe(true));
});
