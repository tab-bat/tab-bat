import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { openOptions } from './options-link';

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
});

describe('the settings at a section', () => {
  it('an open settings tab shows the section, in its window', async () => {
    vi.spyOn(browser.tabs, 'query').mockResolvedValue([{ id: 7, windowId: 2 }] as never);
    const update = vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
    const focus = vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
    const create = vi.spyOn(browser.tabs, 'create');
    await openOptions('lists');
    expect(update).toHaveBeenCalledWith(7, {
      url: expect.stringMatching(/options\.html#lists$/),
      active: true,
    });
    expect(focus).toHaveBeenCalledWith(2, { focused: true });
    expect(create).not.toHaveBeenCalled();
  });

  it('a settings tab without an id counts as not open: a new tab in a normal window', async () => {
    vi.spyOn(browser.tabs, 'query').mockResolvedValue([{ windowId: 2 }] as never);
    vi.spyOn(browser.windows, 'getLastFocused').mockResolvedValue({
      id: 1,
      type: 'normal',
      incognito: false,
    } as never);
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([] as never);
    vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
    const create = vi.spyOn(browser.tabs, 'create').mockResolvedValue({ windowId: 1 } as never);
    await openOptions('lists');
    expect(create).toHaveBeenCalledWith({
      windowId: 1,
      url: expect.stringMatching(/options\.html#lists$/),
    });
  });
});
