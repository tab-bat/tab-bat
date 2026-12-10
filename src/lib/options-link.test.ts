import { describe, expect, it } from 'vitest';
import { optionsOpening } from './options-link';

const URL = 'moz-extension://own/options.html#lists';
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

describe('where the settings open at a section', () => {
  it('an open settings tab shows the section, in its window', () => {
    expect(optionsOpening(URL, { id: 7, windowId: 2 }, normal(1), [normal(1), normal(2)])).toEqual({
      kind: 'show',
      tabId: 7,
      windowId: 2,
      url: URL,
    });
  });

  it('a settings tab without an id counts as not open', () => {
    expect(optionsOpening(URL, { windowId: 2 }, normal(1), [normal(1)])).toEqual({
      kind: 'tab',
      windowId: 1,
      url: URL,
    });
  });

  it('else a new tab in the last used normal window (Chrome, or the Firefox sidebar)', () => {
    expect(optionsOpening(URL, undefined, normal(2), [normal(1), normal(2)])).toEqual({
      kind: 'tab',
      windowId: 2,
      url: URL,
    });
  });

  it('Firefox, from the Tab-Bat window: the browser chooses its last used window, not getAll the oldest', () => {
    // Firefox's getLastFocused gives the Tab-Bat window, getAll lists the oldest first and
    // every active tab counts as used now: its own choice for a new tab is the right one.
    const now = 1000;
    expect(
      optionsOpening(URL, undefined, popup(45), [usedAt(1, now), usedAt(39, now), usedAt(7, now)]),
    ).toEqual({ kind: 'browser', url: URL });
  });

  it('a window of their own when only the Tab-Bat window or private windows are open', () => {
    // Firefox refuses a tab without a normal window ("An unexpected error occurred").
    expect(optionsOpening(URL, undefined, undefined, [])).toEqual({ kind: 'window', url: URL });
    expect(optionsOpening(URL, undefined, popup(4), [popup(4)])).toEqual({
      kind: 'window',
      url: URL,
    });
    expect(optionsOpening(URL, undefined, normal(3, true), [normal(3, true)])).toEqual({
      kind: 'window',
      url: URL,
    });
  });

  describe('with a private window open, which the browser might choose, the window is named', () => {
    it('Chrome, the private window used last: the normal window used last before it', () => {
      expect(
        optionsOpening(URL, undefined, usedAt(9, 900, true), [
          usedAt(1, 100),
          usedAt(9, 900, true),
          usedAt(5, 400),
          usedAt(3, 200),
        ]),
      ).toEqual({ kind: 'tab', windowId: 5, url: URL });
    });

    it('by the active tab, not by a tab used later in an older window', () => {
      expect(
        optionsOpening(URL, undefined, popup(4), [usedAt(1, 100), usedAt(2, 300), normal(8, true)]),
      ).toEqual({ kind: 'tab', windowId: 2, url: URL });
    });

    it('times that do not tell (Firefox: all now; none): the focused window, else the newest', () => {
      const now = 1000;
      expect(
        optionsOpening(URL, undefined, popup(4), [
          usedAt(1, now),
          { ...usedAt(2, now), focused: true },
          usedAt(3, now),
          normal(8, true),
        ]),
      ).toEqual({ kind: 'tab', windowId: 2, url: URL });
      expect(
        optionsOpening(URL, undefined, popup(4), [normal(1), normal(3), normal(8, true)]),
      ).toEqual({ kind: 'tab', windowId: 3, url: URL });
    });

    it('the Tab-Bat window never takes the tab, even when used last', () => {
      const tree = { ...popup(4), tabs: [{ active: true, lastAccessed: 999 }] };
      expect(
        optionsOpening(URL, undefined, tree, [tree, usedAt(1, 100), usedAt(2, 50, true)]),
      ).toEqual({ kind: 'tab', windowId: 1, url: URL });
    });
  });
});
