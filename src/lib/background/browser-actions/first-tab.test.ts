import { describe, expect, it } from 'vitest';
import type { TabNode } from '../../tree/types';
import { firstTabToOpen, frontTab } from './first-tab';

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
  const a = tab('a', 'https://example.com/a');
  const b = tab('b', 'https://example.com/b', { active: true });
  const c = tab('c', 'https://example.com/c');

  it('the one that comes to the front: asked for, else active when it closed, else the first', () => {
    expect(firstTabToOpen([a, b, c], { ...normal, front: 'c' })).toEqual({
      node: c,
      url: 'https://example.com/c',
    });
    expect(firstTabToOpen([a, b, c], normal)?.node).toBe(b);
    expect(firstTabToOpen([a, c], normal)?.node).toBe(a);
    expect(frontTab([a, b, c], 'gone')).toBe(b);
  });

  it('one by one: its next tab, which comes to the front, not its pinned tab', () => {
    const pinned = tab('p', 'https://example.com/p', { pinned: true, active: true });
    const next = tab('n', 'https://example.com/n');
    expect(firstTabToOpen([pinned, next], { ...normal, front: 'n' })?.node).toBe(next);
    // Only pinned tabs: the one that was in front.
    expect(firstTabToOpen([pinned], normal)?.node).toBe(pinned);
  });

  it("a new tab page: the browser's own, without an address", () => {
    const result = firstTabToOpen([tab('n', 'chrome://newtab/')], normal);
    expect(result?.node.id).toBe('n');
    expect(result).not.toHaveProperty('url');
  });

  it('none to open: none', () => {
    expect(firstTabToOpen([], normal)).toBeUndefined();
  });

  it('one in front that would open as a placeholder page: the first instead, else none', () => {
    for (const url of [
      'javascript:alert(1)',
      'view-source:https://example.com/',
      'chrome-extension://other/page.html',
    ]) {
      const x = tab('x', url, { active: true });
      expect(firstTabToOpen([a, x], normal)?.node).toBe(a);
      expect(firstTabToOpen([x, a], normal)).toBeUndefined();
      expect(firstTabToOpen([x], normal)).toBeUndefined();
    }
  });

  it('in a private window, one that cannot open there: never with the window', () => {
    const x = tab('x', 'view-source:https://example.com/');
    expect(firstTabToOpen([x, b], { ...normal, privateWindow: true })?.node).toBe(b);
    expect(firstTabToOpen([x, a], { ...normal, privateWindow: true })).toBeUndefined();
    expect(firstTabToOpen([a], { ...normal, privateWindow: true })?.url).toBe(
      'https://example.com/a',
    );
  });

  it('Firefox: in its container if allowed, never in a private window', () => {
    const tabs = [tab('c', 'https://example.com/c', { container: 'firefox-container-2' })];
    const firefox = { ...normal, firefox: true };
    expect(firstTabToOpen(tabs, { ...firefox, containers: true })).toEqual({
      node: tabs[0],
      url: 'https://example.com/c',
      cookieStoreId: 'firefox-container-2',
    });
    expect(firstTabToOpen(tabs, firefox)).not.toHaveProperty('cookieStoreId');
    expect(
      firstTabToOpen(tabs, { ...firefox, privateWindow: true, containers: true }),
    ).not.toHaveProperty('cookieStoreId');
  });
});
