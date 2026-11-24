import { afterEach, describe, expect, it, vi } from 'vitest';
import { isFirefox } from '../platform';
import { canOpenPrivately } from './browser-io';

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
