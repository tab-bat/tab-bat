import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setupPendingSetting } from '@/lib/settings';
import { setupAgain } from './setup-again';

const shown = vi.hoisted(() => ({ order: [] as string[] }));
vi.mock('@/lib/tree-window', () => ({
  showTreeWindow: async () => {
    shown.order.push(`window, setup ${String(await setupPendingSetting.getValue())}`);
  },
}));

describe('the setup again', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    shown.order = [];
  });

  it('is asked for first, then the Tab-Bat window shows it', async () => {
    await setupAgain();
    expect(await setupPendingSetting.getValue()).toBe(true);
    expect(shown.order).toEqual(['window, setup true']);
  });
});
