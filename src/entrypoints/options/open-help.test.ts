import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { helpRequestSetting } from '@/lib/help-links';
import { openHelp } from './open-help';

const shown = vi.hoisted(() => ({ order: [] as string[] }));
vi.mock('@/lib/tree-window', () => ({
  showTreeWindow: async () => {
    shown.order.push(`window, help at ${(await helpRequestSetting.getValue())?.part}`);
  },
}));

describe('the help from the settings', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    shown.order = [];
  });

  it('is asked for at its part first, then the Tab-Bat window shows it', async () => {
    await openHelp('safety');
    expect(shown.order).toEqual(['window, help at safety']);
    expect((await helpRequestSetting.getValue())?.at).toBeTypeOf('number');
  });
});
