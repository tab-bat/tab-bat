import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { normalWindowChoice, openInNormalWindow } from './normal-window';

const normal = (id: number, incognito = false) => ({ id, type: 'normal' as const, incognito });
const popup = (id: number) => ({ id, type: 'popup' as const, incognito: false });
/** A normal window whose active tab was used at `used`, beside a tab used later. */
const usedAt = (id: number, used: number, incognito = false) => ({
  ...normal(id, incognito),
  tabs: [
    { active: false, lastAccessed: used + 5000 },
    { active: true, lastAccessed: used },
  ],
});

describe('the window for a new tab', () => {
  it('the last used normal window (Chrome, or the Firefox sidebar)', () => {
    expect(normalWindowChoice(normal(2), [normal(1), normal(2)])).toEqual({
      kind: 'tab',
      windowId: 2,
    });
  });

  it('Firefox, from the Tab-Bat window: the browser chooses its last used window, not getAll the oldest', () => {
    // Firefox's getLastFocused gives the Tab-Bat window, getAll lists the oldest first and
    // every active tab counts as used now: its own choice for a new tab is the right one.
    const now = 1000;
    expect(
      normalWindowChoice(popup(45), [usedAt(1, now), usedAt(39, now), usedAt(7, now)]),
    ).toEqual({ kind: 'browser' });
  });

  it('a new window when only the Tab-Bat window or private windows are open', () => {
    // Firefox refuses a tab without a normal window ("An unexpected error occurred").
    expect(normalWindowChoice(undefined, [])).toEqual({ kind: 'window' });
    expect(normalWindowChoice(popup(4), [popup(4)])).toEqual({ kind: 'window' });
    expect(normalWindowChoice(normal(3, true), [normal(3, true)])).toEqual({ kind: 'window' });
  });

  describe('with a private window open, which the browser might choose, the window is named', () => {
    it('Chrome, the private window used last: the normal window used last before it', () => {
      expect(
        normalWindowChoice(usedAt(9, 900, true), [
          usedAt(1, 100),
          usedAt(9, 900, true),
          usedAt(5, 400),
          usedAt(3, 200),
        ]),
      ).toEqual({ kind: 'tab', windowId: 5 });
    });

    it('by the active tab, not by a tab used later in an older window', () => {
      expect(
        normalWindowChoice(popup(4), [usedAt(1, 100), usedAt(2, 300), normal(8, true)]),
      ).toEqual({ kind: 'tab', windowId: 2 });
    });

    it('times that do not tell (Firefox: all now; none): the focused window, else the newest', () => {
      const now = 1000;
      expect(
        normalWindowChoice(popup(4), [
          usedAt(1, now),
          { ...usedAt(2, now), focused: true },
          usedAt(3, now),
          normal(8, true),
        ]),
      ).toEqual({ kind: 'tab', windowId: 2 });
      expect(normalWindowChoice(popup(4), [normal(1), normal(3), normal(8, true)])).toEqual({
        kind: 'tab',
        windowId: 3,
      });
    });

    it('the Tab-Bat window never takes the tab, even when used last', () => {
      const tree = { ...popup(4), tabs: [{ active: true, lastAccessed: 999 }] };
      expect(normalWindowChoice(tree, [tree, usedAt(1, 100), usedAt(2, 50, true)])).toEqual({
        kind: 'tab',
        windowId: 1,
      });
    });
  });
});

describe('opening tabs in a normal window', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.restoreAllMocks();
  });

  /** The windows open now, as the browser reports them. */
  function seen(lastFocused: object | undefined, windows: object[]) {
    const focused = vi.spyOn(browser.windows, 'getLastFocused');
    if (lastFocused) focused.mockResolvedValue(lastFocused as never);
    else focused.mockRejectedValue(new Error('No window'));
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue(windows as never);
    const update = vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
    return { update };
  }

  it('nothing to open: nothing is asked', async () => {
    const getAll = vi.spyOn(browser.windows, 'getAll');
    expect(await openInNormalWindow([])).toEqual([]);
    expect(getAll).not.toHaveBeenCalled();
  });

  it('into the window chosen, which comes to the front', async () => {
    const { update } = seen(usedAt(9, 900, true), [usedAt(5, 400), usedAt(9, 900, true)]);
    const create = vi
      .spyOn(browser.tabs, 'create')
      .mockImplementation(async ({ windowId }) => ({ windowId }) as never);
    expect(await openInNormalWindow(['https://a.example/', 'https://b.example/'])).toEqual([]);
    expect(create.mock.calls.map(([props]) => props)).toEqual([
      { windowId: 5, url: 'https://a.example/' },
      { windowId: 5, url: 'https://b.example/' },
    ]);
    expect(update).toHaveBeenCalledWith(5, { focused: true });
  });

  it('where the browser puts the first, the others after it', async () => {
    const { update } = seen(popup(4), [normal(1), normal(2)]);
    const create = vi
      .spyOn(browser.tabs, 'create')
      .mockImplementation(async ({ windowId }) => ({ windowId: windowId ?? 2 }) as never);
    expect(await openInNormalWindow(['https://a.example/', 'https://b.example/'])).toEqual([]);
    expect(create.mock.calls.map(([props]) => props.windowId)).toEqual([undefined, 2]);
    expect(update).toHaveBeenCalledWith(2, { focused: true });
  });

  it('only the Tab-Bat window or private windows: a new normal window holds them all', async () => {
    seen(popup(4), [normal(3, true)]);
    const create = vi.spyOn(browser.tabs, 'create');
    const createWindow = vi.spyOn(browser.windows, 'create').mockResolvedValue({ id: 6 } as never);
    expect(await openInNormalWindow(['https://a.example/', 'https://b.example/'])).toEqual([]);
    expect(create).not.toHaveBeenCalled();
    expect(createWindow).toHaveBeenCalledWith({
      url: ['https://a.example/', 'https://b.example/'],
      type: 'normal',
      focused: true,
      incognito: false,
    });
  });

  it('the browser refuses the first tab: a new window; one refused later is left out', async () => {
    seen(popup(4), [normal(1)]);
    const create = vi.spyOn(browser.tabs, 'create').mockRejectedValue(new Error('refused'));
    const createWindow = vi.spyOn(browser.windows, 'create').mockResolvedValue({ id: 6 } as never);
    expect(await openInNormalWindow(['https://a.example/', 'https://b.example/'])).toEqual([]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(createWindow).toHaveBeenCalledWith(
      expect.objectContaining({ url: ['https://a.example/', 'https://b.example/'] }),
    );

    create.mockReset();
    create.mockResolvedValueOnce({ windowId: 1 } as never).mockRejectedValue(new Error('no'));
    createWindow.mockClear();
    expect(await openInNormalWindow(['https://a.example/', 'https://b.example/'])).toEqual([1]);
    expect(createWindow).not.toHaveBeenCalled();
  });

  it('nothing could open: all of them named, and it does not reject', async () => {
    seen(undefined, []);
    vi.spyOn(browser.windows, 'create').mockRejectedValue(new Error('refused'));
    expect(await openInNormalWindow(['https://a.example/'])).toEqual([0]);
  });
});
