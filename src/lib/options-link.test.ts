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

  it('unknown tabs (the query refused): a new tab in a normal window', async () => {
    vi.spyOn(browser.tabs, 'query').mockRejectedValue(new Error('no tabs'));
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

  it('an open settings tab without a window: the section shows, no window is focused', async () => {
    vi.spyOn(browser.tabs, 'query').mockResolvedValue([{ id: 7 }] as never);
    const update = vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
    const focus = vi.spyOn(browser.windows, 'update');
    await openOptions('lists');
    expect(update).toHaveBeenCalledWith(7, expect.objectContaining({ active: true }));
    expect(focus).not.toHaveBeenCalled();
  });

  it('the settings tab closed meanwhile: no error, and its window is not focused', async () => {
    vi.spyOn(browser.tabs, 'query').mockResolvedValue([{ id: 7, windowId: 2 }] as never);
    vi.spyOn(browser.tabs, 'update').mockRejectedValue(new Error('No tab with id: 7'));
    const focus = vi.spyOn(browser.windows, 'update');
    await expect(openOptions('lists')).resolves.toBeUndefined();
    expect(focus).not.toHaveBeenCalled();
  });
});

describe('the settings without a section', () => {
  it("open as the browser's own way of opening them does", async () => {
    const page = vi.spyOn(browser.runtime, 'openOptionsPage').mockResolvedValue();
    const query = vi.spyOn(browser.tabs, 'query');
    await openOptions();
    expect(page).toHaveBeenCalledOnce();
    expect(query).not.toHaveBeenCalled();
  });

  it('refused by the browser: no error for the click that asked', async () => {
    vi.spyOn(browser.runtime, 'openOptionsPage').mockRejectedValue(new Error('refused'));
    await expect(openOptions()).resolves.toBeUndefined();
  });
});
