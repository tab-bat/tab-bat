import { describe, expect, it } from 'vitest';
import type { TabNode } from '../../tree/types';
import { firstTabToOpen } from './first-tab';

const OWN = 'chrome-extension://tabbat';

const tab = (id: string, url: string, extra: Partial<TabNode> = {}): TabNode => ({
  id,
  type: 'tab',
  parentId: 'w',
  children: [],
  chromeTabId: null,
  url,
  title: id,
  pinned: false,
  active: false,
  ...extra,
});

const normal = { privateWindow: false, ownOrigin: OWN, firefox: false };

describe('the tab a saved window is created with', () => {
  it('the first of the tabs to open, with its address', () => {
    const tabs = [tab('a', 'https://example.com/a'), tab('b', 'https://example.com/b')];
    expect(firstTabToOpen(tabs, normal)).toEqual({
      node: tabs[0],
      url: 'https://example.com/a',
    });
  });

  it('one by one: the first of those it opens (its pinned tab, then its next tab)', () => {
    const pinned = tab('p', 'https://example.com/p', { pinned: true });
    const next = tab('n', 'https://example.com/n');
    expect(firstTabToOpen([pinned, next], normal)?.node).toBe(pinned);
    expect(firstTabToOpen([next], normal)?.node).toBe(next);
  });

  it("a new tab page: the browser's own, without an address", () => {
    const result = firstTabToOpen([tab('n', 'chrome://newtab/')], normal);
    expect(result?.node.id).toBe('n');
    expect(result).not.toHaveProperty('url');
  });

  it('none to open: none', () => {
    expect(firstTabToOpen([], normal)).toBeUndefined();
  });

  it('one that would open as a placeholder page: none, the window opens empty as before', () => {
    for (const url of [
      'javascript:alert(1)',
      'view-source:https://example.com/',
      'chrome-extension://other/page.html',
    ]) {
      expect(firstTabToOpen([tab('x', url), tab('b', 'https://example.com/b')], normal)).toBe(
        undefined,
      );
    }
  });

  it('in a private window, one that cannot open there: none, it stays saved as before', () => {
    const tabs = [tab('x', 'view-source:https://example.com/'), tab('b', 'https://example.com/b')];
    expect(firstTabToOpen(tabs, { ...normal, privateWindow: true })).toBeUndefined();
    expect(
      firstTabToOpen([tab('w', 'https://example.com/w')], { ...normal, privateWindow: true })?.url,
    ).toBe('https://example.com/w');
  });

  it('Firefox: in its container, never in a private window', () => {
    const tabs = [tab('c', 'https://example.com/c', { container: 'firefox-container-2' })];
    const firefox = { ...normal, firefox: true };
    expect(firstTabToOpen(tabs, { ...firefox, container: 'firefox-container-2' })).toEqual({
      node: tabs[0],
      url: 'https://example.com/c',
      cookieStoreId: 'firefox-container-2',
    });
    expect(firstTabToOpen(tabs, firefox)).not.toHaveProperty('cookieStoreId');
    expect(
      firstTabToOpen(tabs, { ...firefox, privateWindow: true, container: 'firefox-container-2' }),
    ).not.toHaveProperty('cookieStoreId');
  });
});
