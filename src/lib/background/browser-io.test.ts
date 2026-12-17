import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { isFirefox } from '../platform';
import {
  bringBack,
  canOpenPrivately,
  gone,
  ignoreGone,
  readGroups,
  readWindow,
  tabOpening,
} from './browser-io';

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

describe('a call on something that may be gone', () => {
  it('gives its value, or undefined when the browser refuses it', async () => {
    expect(await gone(Promise.resolve(3))).toBe(3);
    expect(await gone(Promise.reject(new Error('No tab with id: 1')))).toBeUndefined();
    await expect(ignoreGone(Promise.reject(new Error('No window')))).resolves.toBeUndefined();
  });
});

describe("reading the browser's groups and windows", () => {
  const groupsApi = Object.getOwnPropertyDescriptor(browser, 'tabGroups');
  afterEach(() => {
    if (groupsApi) Object.defineProperty(browser, 'tabGroups', groupsApi);
    else Reflect.deleteProperty(browser, 'tabGroups');
    vi.restoreAllMocks();
  });
  const withGroups = (query: () => Promise<unknown>) =>
    Object.defineProperty(browser, 'tabGroups', { value: { query }, configurable: true });

  it('groups as the tree takes them; none where the browser has none or refuses', async () => {
    withGroups(() =>
      Promise.resolve([{ id: 5, windowId: 1, title: '', color: 'blue', collapsed: true }]),
    );
    expect(await readGroups(1)).toEqual([
      { id: 5, windowId: 1, title: undefined, color: 'blue', collapsed: true },
    ]);
    withGroups(() => Promise.reject(new Error('No window with id: 1')));
    expect(await readGroups(1)).toBeUndefined();
    Object.defineProperty(browser, 'tabGroups', { value: undefined, configurable: true });
    expect(await readGroups()).toBeUndefined();
  });

  it('a window that is gone or not tracked (a devtools window) is none', async () => {
    withGroups(() => Promise.resolve([]));
    vi.spyOn(browser.windows, 'get').mockResolvedValueOnce({
      id: 7,
      type: 'devtools',
      focused: false,
      incognito: false,
      alwaysOnTop: false,
    } as never);
    expect(await readWindow(7)).toBeUndefined();
    vi.spyOn(browser.windows, 'get').mockRejectedValueOnce(new Error('No window with id: 8'));
    expect(await readWindow(8)).toBeUndefined();
  });
});

describe('bringing a window back to the front', () => {
  afterEach(() => vi.restoreAllMocks());
  const update = () => vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);

  it('focuses it; one minimized or gone meanwhile is left', async () => {
    const updated = update();
    const get = vi.spyOn(browser.windows, 'get');
    get.mockResolvedValueOnce({ id: 7, state: 'normal' } as never);
    await bringBack(7);
    expect(updated.mock.calls).toEqual([[7, { focused: true }]]);
    get.mockResolvedValueOnce({ id: 7, state: 'minimized' } as never);
    await bringBack(7);
    get.mockRejectedValueOnce(new Error('No window with id: 7'));
    await bringBack(7);
    expect(updated).toHaveBeenCalledTimes(1);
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
