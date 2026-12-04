import { describe, expect, it } from 'vitest';
import {
  canLoadFavicon,
  faviconTone,
  iconFromSite,
  iconTone,
  loadableFavicon,
  storedFavicon,
} from './favicon';
import { hasFaviconStore } from './platform';

describe('page icons', () => {
  const own = 'chrome-extension://agfddpneefbpngbacdleacpfbhfhdkch';

  it('loads web icons and its own, not those of other extensions or the browser', () => {
    expect(canLoadFavicon('https://example.com/favicon.ico', own)).toBe(true);
    expect(canLoadFavicon('data:image/png;base64,AAAA', own)).toBe(true);
    expect(canLoadFavicon(`${own}/icon/32.png`, own)).toBe(true);
    expect(
      canLoadFavicon('chrome-extension://laookkfknpbbblfpciffpaejjkokdgca/img/logo-small.svg', own),
    ).toBe(false);
    expect(canLoadFavicon('chrome://theme/IDR_EXTENSIONS_FAVICON', own)).toBe(false);
    expect(canLoadFavicon(undefined, own)).toBe(false);
  });

  it("asks the browser's store only for web pages and files, in any case", () => {
    expect(storedFavicon('chrome://settings/')).toBeUndefined();
    expect(storedFavicon('javascript:alert(1)')).toBeUndefined();
    for (const page of ['https://example.com/', 'HTTP://EXAMPLE.COM/', 'file:///C:/a.html']) {
      const stored = storedFavicon(page, 16);
      if (!hasFaviconStore) expect(stored).toBeUndefined();
      else expect(new URL(stored!).searchParams.get('pageUrl')).toBe(page);
    }
  });

  it('an icon not drawn yet and not on the web has no tone (no second copy is asked for)', async () => {
    const image = { currentSrc: 'blob:own/icon', src: '', naturalWidth: 0, naturalHeight: 0 };
    expect(await faviconTone(image as HTMLImageElement)).toBeUndefined();
  });
});

describe('iconTone', () => {
  /** A 4x4 icon: `filled` pixels of one colour, the rest transparent. */
  const icon = (filled: number, [r, g, b]: [number, number, number]): number[] =>
    Array.from({ length: 16 }, (_, i) => (i < filled ? [r, g, b, 255] : [0, 0, 0, 0])).flat();

  it('finds all-white and all-black icons on a transparent background', () => {
    expect(iconTone(icon(8, [255, 255, 255]))).toBe('light');
    expect(iconTone(icon(8, [0, 0, 0]))).toBe('dark');
  });

  it('leaves coloured icons and icons with their own background alone', () => {
    expect(iconTone(icon(8, [30, 100, 200]))).toBeUndefined();
    // GitHub’s dark grey counts as dark: it vanishes on a dark list.
    expect(iconTone(icon(8, [36, 41, 47]))).toBe('dark');
    expect(iconTone(icon(8, [255, 102, 0]))).toBeUndefined();
    expect(iconTone(icon(16, [255, 255, 255]))).toBeUndefined();
    expect(iconTone(icon(0, [255, 255, 255]))).toBeUndefined();
  });
});

describe('icons of private tabs', () => {
  it('only those that need no network', () => {
    expect(loadableFavicon('https://example.com/favicon.ico', true)).toBe(false);
    expect(loadableFavicon('http://example.com/favicon.ico', true)).toBe(false);
    expect(loadableFavicon('data:image/png;base64,AAAA', true)).toBe(true);
    expect(loadableFavicon('blob:https://example.com/1', true)).toBe(true);
    expect(loadableFavicon(undefined, true)).toBe(false);
  });

  it('a normal tab loads its icon from the web', () => {
    expect(loadableFavicon('https://example.com/favicon.ico')).toBe(true);
    expect(loadableFavicon('chrome://theme/IDR_EXTENSIONS_FAVICON')).toBe(false);
  });
});

describe('icons from the site, by list', () => {
  const normal = { opensPrivately: false, keptPrivate: false };
  const sealed = { opensPrivately: false, keptPrivate: true };
  const opens = { opensPrivately: true, keptPrivate: true };

  it('a normal list loads them, open or saved', () => {
    expect(iconFromSite(normal, true)).toBe(true);
    expect(iconFromSite(normal, false)).toBe(true);
  });

  it('a private list in normal windows only for open tabs, not for saved ones', () => {
    expect(iconFromSite(sealed, true)).toBe(true);
    expect(iconFromSite(sealed, false)).toBe(false);
  });

  it('a list of private windows never', () => {
    expect(iconFromSite(opens, true)).toBe(false);
    expect(iconFromSite(opens, false)).toBe(false);
  });
});
