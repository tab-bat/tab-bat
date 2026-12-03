/**
 * The button that copies a text (an address, a key): it says "Copied" in a status after the
 * copy, and nothing when the clipboard refuses.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/lib/i18n';
import CopyText from './CopyText.svelte';

const ADDRESS = 'chrome://extensions/shortcuts';

function clipboard(writeText: (text: string) => Promise<void>) {
  const write = vi.fn(writeText);
  vi.stubGlobal('navigator', { clipboard: { writeText: write } });
  return write;
}

describe('copying a text', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('copies, says so in a status, and stops saying so after a moment', async () => {
    vi.useFakeTimers();
    const write = clipboard(() => Promise.resolve());
    render(CopyText, { text: ADDRESS, label: t.options.newTabCopyAddress });
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    await fireEvent.click(screen.getByRole('button', { name: t.options.newTabCopyAddress }));
    await vi.advanceTimersByTimeAsync(0);
    expect(write).toHaveBeenCalledWith(ADDRESS);
    expect(status.textContent).toBe(t.common.copied);
    await vi.advanceTimersByTimeAsync(3000);
    expect(status.textContent).toBe('');
  });

  it('a refused clipboard is not an error and nothing is claimed', async () => {
    const write = clipboard(() => Promise.reject(new Error('refused')));
    render(CopyText, { text: ADDRESS, label: t.options.newTabCopyAddress });
    await fireEvent.click(screen.getByRole('button', { name: t.options.newTabCopyAddress }));
    await new Promise((done) => setTimeout(done));
    expect(write).toHaveBeenCalledWith(ADDRESS);
    expect(screen.getByRole('status').textContent).toBe('');
  });
});
