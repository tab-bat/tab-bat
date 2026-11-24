import { afterEach, describe, expect, it, vi } from 'vitest';
import { isFirefox } from '../platform';
import { canOpenPrivately, tabOpening, windowIsPrivate } from './browser-io';

afterEach(() => vi.unstubAllGlobals());

describe('what opens in a private window', () => {
  it('web pages in every browser, local files only in Chrome', () => {
    for (const firefox of [false, true]) {
      expect(canOpenPrivately('https://example.com/', firefox)).toBe(true);
      expect(canOpenPrivately('HTTP://example.com/', firefox)).toBe(true);
      expect(canOpenPrivately('chrome://settings/', firefox)).toBe(false);
      expect(canOpenPrivately('about:config', firefox)).toBe(false);
    }
    expect(canOpenPrivately('file:///home/notes.html', false)).toBe(true);
    expect(canOpenPrivately('file:///home/notes.html', true)).toBe(false);
  });

  // The browser is known from the build (see platform.ts); a user agent can say anything.
  it('goes by the build, not by the user agent', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux) Gecko Firefox/140.0' });
    expect(canOpenPrivately('file:///home/notes.html')).toBe(!isFirefox);
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Chrome/140.0' });
    expect(canOpenPrivately('file:///home/notes.html')).toBe(!isFirefox);
  });
});

describe('how a saved tab opens', () => {
  const own = 'chrome-extension://own';
  const normal = { privateWindow: false, ownOrigin: own, firefox: false };
  const priv = { privateWindow: true, ownOrigin: own, firefox: false };

  it('in a normal window: at its address, or as the placeholder page', () => {
    expect(tabOpening('https://example.com/', normal)).toBe('address');
    expect(tabOpening('chrome://newtab/', normal)).toBe('address');
    expect(tabOpening('chrome://settings', normal)).toBe('address');
    expect(tabOpening('view-source:https://example.com/', normal)).toBe('placeholder');
    expect(tabOpening('data:text/html,x', normal)).toBe('placeholder');
    expect(tabOpening('chrome://flags', normal)).toBe('placeholder');
  });

  // The placeholder page is Tab-Bat's own: never in a private window, whatever the address.
  it('in a private window: only what opens privately, never the placeholder page', () => {
    expect(tabOpening('https://example.com/', priv)).toBe('address');
    expect(tabOpening('chrome://newtab/', priv)).toBe('address');
    expect(tabOpening('file:///home/a.html', priv)).toBe('address');
    expect(tabOpening('file:///home/a.html', { ...priv, firefox: true })).toBe('stay-saved');
    for (const url of [
      'view-source:https://example.com/',
      'data:text/html,x',
      'javascript:alert(1)',
      'chrome://settings',
      'chrome://flags',
      `${own}/options.html`,
      'chrome-extension://other/page.html',
    ]) {
      expect(tabOpening(url, priv)).toBe('stay-saved');
    }
  });
});

describe('whether a window is private', () => {
  it('as the browser says; a window it cannot tell about counts as private', () => {
    expect(windowIsPrivate({ incognito: true })).toBe(true);
    expect(windowIsPrivate({ incognito: false })).toBe(false);
    expect(windowIsPrivate(undefined)).toBe(true);
  });
});
