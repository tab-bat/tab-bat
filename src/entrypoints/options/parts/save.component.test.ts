import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { save, savedNote } from './save.svelte';

describe('the "Saved" note', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows after the write, and goes again after a moment', async () => {
    await save(Promise.resolve());
    expect(savedNote.visible).toBe(true);
    vi.advanceTimersByTime(1499);
    expect(savedNote.visible).toBe(true);
    // A second write in between starts the moment over.
    await save(Promise.resolve());
    vi.advanceTimersByTime(1499);
    expect(savedNote.visible).toBe(true);
    vi.advanceTimersByTime(1);
    expect(savedNote.visible).toBe(false);
  });

  it('a write that fails shows nothing', async () => {
    await expect(save(Promise.reject(new Error('full')))).rejects.toThrow('full');
    expect(savedNote.visible).toBe(false);
  });
});
