import { describe, expect, it, vi } from 'vitest';
import { browserFeatures } from './platform';
import { openSidePanel, type PanelApi } from './side-panel';

describe('what the browser offers', () => {
  it('by the APIs present, not by the browser', () => {
    expect(browserFeatures({ sidePanel: {}, tabs: { createSplit: () => undefined } })).toEqual({
      panel: 'side-panel',
      splitView: true,
    });
    // Firefox: a sidebar, no split view.
    expect(browserFeatures({ sidebarAction: {}, tabs: {} })).toEqual({
      panel: 'sidebar',
      splitView: false,
    });
    // A Chromium browser without a side panel API and without split view.
    expect(browserFeatures({ tabs: {} })).toEqual({ panel: 'none', splitView: false });
    expect(browserFeatures({})).toEqual({ panel: 'none', splitView: false });
  });
});

describe('opening the side panel', () => {
  const refused = () => Promise.reject(new Error('not from a click'));

  it('opens Chrome’s side panel in the given window', () => {
    const open = vi.fn(refused);
    expect(openSidePanel(7, {}, { sidePanel: { open } })).toBe(true);
    expect(open).toHaveBeenCalledWith({ windowId: 7 });
    expect(openSidePanel(undefined, {}, { sidePanel: { open } })).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('toggles or opens Firefox’s sidebar', () => {
    const sidebarAction = { open: vi.fn(refused), toggle: vi.fn(refused) };
    const api: PanelApi = { sidebarAction };
    expect(openSidePanel(7, {}, api)).toBe(true);
    expect(sidebarAction.toggle).toHaveBeenCalledTimes(1);
    expect(openSidePanel(7, { toggle: false }, api)).toBe(true);
    expect(sidebarAction.open).toHaveBeenCalledTimes(1);
  });

  it('says when the browser has neither, so that the shortcut can tell', () => {
    expect(openSidePanel(7, {}, {})).toBe(false);
  });
});
