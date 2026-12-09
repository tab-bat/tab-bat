import { describe, expect, it, vi } from 'vitest';
import { browserFeatures } from './platform';
import { openSidePanel, panelToggle, toggleSidePanel, type PanelApi } from './side-panel';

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

describe('the side panel shortcut', () => {
  const ok = () => Promise.resolve();

  it('opens the panel where none shows, closes it where one does', () => {
    const api: PanelApi = { sidePanel: { open: vi.fn(ok), close: vi.fn(ok) } };
    expect(panelToggle(7, [], api)).toBe('open');
    expect(panelToggle(7, [8], api)).toBe('open');
    expect(panelToggle(7, [7, 8], api)).toBe('close');
    expect(panelToggle(undefined, [7], api)).toBe('open');
  });

  it('asks the page in the panel to close itself when Chrome has no close', () => {
    const api: PanelApi = { sidePanel: { open: vi.fn(ok) } };
    expect(panelToggle(7, [7], api)).toBe('ask-page');
    const askPage = vi.fn();
    expect(toggleSidePanel(7, [7], askPage, api)).toBe(true);
    expect(askPage).toHaveBeenCalledWith(7);
    expect(api.sidePanel?.open).not.toHaveBeenCalled();
  });

  it('closes with sidePanel.close and opens with sidePanel.open', () => {
    const sidePanel = { open: vi.fn(ok), close: vi.fn(ok) };
    const askPage = vi.fn();
    toggleSidePanel(7, [7], askPage, { sidePanel });
    expect(sidePanel.close).toHaveBeenCalledWith({ windowId: 7 });
    expect(sidePanel.open).not.toHaveBeenCalled();
    toggleSidePanel(7, [], askPage, { sidePanel });
    expect(sidePanel.open).toHaveBeenCalledWith({ windowId: 7 });
    expect(askPage).not.toHaveBeenCalled();
  });

  it('leaves Firefox’s sidebar to its own toggle', () => {
    const sidebarAction = { open: vi.fn(ok), toggle: vi.fn(ok) };
    expect(panelToggle(7, [7], { sidebarAction })).toBe('open');
    expect(toggleSidePanel(7, [7], vi.fn(), { sidebarAction })).toBe(true);
    expect(sidebarAction.toggle).toHaveBeenCalledTimes(1);
  });

  it('says when the browser has no panel', () => {
    expect(toggleSidePanel(7, [7], vi.fn(), {})).toBe(false);
  });
});
