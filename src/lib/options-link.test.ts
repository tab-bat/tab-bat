import { describe, expect, it } from 'vitest';
import { optionsOpening } from './options-link';

const URL = 'moz-extension://own/options.html#lists';
const normal = (id: number, incognito = false) => ({ id, type: 'normal' as const, incognito });
const popup = (id: number) => ({ id, type: 'popup' as const, incognito: false });

describe('where the settings open at a section', () => {
  it('an open settings tab shows the section, in its window', () => {
    expect(optionsOpening(URL, { id: 7, windowId: 2 }, normal(1), [normal(1), normal(2)])).toEqual({
      kind: 'show',
      tabId: 7,
      windowId: 2,
      url: URL,
    });
  });

  it('else a new tab in the last used normal window', () => {
    expect(optionsOpening(URL, undefined, normal(2), [normal(1), normal(2)])).toEqual({
      kind: 'tab',
      windowId: 2,
      url: URL,
    });
  });

  it('not in a private window: another normal window takes the tab', () => {
    expect(optionsOpening(URL, undefined, normal(3, true), [normal(3, true), normal(1)])).toEqual({
      kind: 'tab',
      windowId: 1,
      url: URL,
    });
  });

  it('a window of their own when only the Tab-Bat window or private windows are open', () => {
    // Firefox refuses a tab here ("An unexpected error occurred"): no window is named for it.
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

  it('a settings tab without an id counts as not open', () => {
    expect(optionsOpening(URL, { windowId: 2 }, normal(1), [normal(1)])).toEqual({
      kind: 'tab',
      windowId: 1,
      url: URL,
    });
  });
});
