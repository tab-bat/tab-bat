import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearPageTexts,
  extractPageText,
  loadPageTexts,
  pageTextSize,
  prunePageTexts,
  readablePage,
  savePageText,
} from './page-text';

describe('which pages are read', () => {
  it('web pages only, not those of the browser, extensions or files', () => {
    expect(readablePage('https://example.com/')).toBe(true);
    expect(readablePage('http://example.com/a')).toBe(true);
    // Decided by the parsed scheme, as everywhere (`isWebUrl`): in any case, and a short
    // form the browser would open as https://example.com/ is that page.
    expect(readablePage('HTTPS://EXAMPLE.COM/')).toBe(true);
    expect(readablePage('https:example.com')).toBe(true);
    for (const url of [
      undefined,
      '',
      'chrome://settings',
      'chrome-extension://abc/tree.html',
      'moz-extension://abc/tree.html',
      'about:blank',
      'file:///C:/x.html',
      'data:text/html,x',
      'javascript:alert(1)',
      'view-source:https://example.com',
      'https://',
    ]) {
      expect(readablePage(url), String(url)).toBe(false);
    }
  });
});

describe('the page texts kept here', () => {
  afterEach(() => clearPageTexts());

  it('go there and back by address; saving again replaces', async () => {
    await savePageText('https://a', 'first text');
    await savePageText('https://b', 'second');
    await savePageText('https://a', 'new text');
    expect(await loadPageTexts()).toEqual(
      new Map([
        ['https://a', 'new text'],
        ['https://b', 'second'],
      ]),
    );
    expect(await pageTextSize()).toEqual({
      pages: 2,
      bytes: ('https://a'.length + 'new text'.length + 'https://b'.length + 6) * 2,
    });
  });

  it('pages no longer in the tree go; clearing takes everything', async () => {
    await savePageText('https://a', 'a');
    await savePageText('https://b', 'b');
    await savePageText('https://c', 'c');
    expect(await prunePageTexts(new Set(['https://b']))).toBe(2);
    expect([...(await loadPageTexts()).keys()]).toEqual(['https://b']);
    expect(await prunePageTexts(new Set(['https://b']))).toBe(0);
    await clearPageTexts();
    expect(await pageTextSize()).toEqual({ pages: 0, bytes: 0 });
  });
});

describe('what is read from a page', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A page as far as `extractPageText` looks at it. */
  function page({
    meta = {} as Record<string, string>,
    ld = [] as string[],
    headings = [] as string[],
    body = '',
  }) {
    vi.stubGlobal('document', {
      querySelector: (selector: string) => {
        const content = meta[selector];
        return content === undefined ? null : { getAttribute: () => content };
      },
      querySelectorAll: (selector: string) =>
        selector.startsWith('script')
          ? ld.map((textContent) => ({ textContent }))
          : headings.map((textContent) => ({ textContent })),
      body: { innerText: body },
    });
  }

  it('what the page says about itself, structured data, headings', () => {
    page({
      meta: {
        'meta[name="description"]': '  A   hotel by the lake ',
        'meta[property="og:title"]': 'Hotel',
      },
      ld: [
        JSON.stringify({ '@graph': [{ headline: 'Rooms', keywords: ['Lake', 3, 'Mountains'] }] }),
        '{ broken',
      ],
      headings: ['Welcome', 'Prices'],
      body: 'The whole text of the page',
    });
    // Little said about itself: the visible text comes along.
    expect(extractPageText(1000)).toBe(
      'A hotel by the lake · Hotel · Rooms · Lake Mountains Welcome · Prices The whole text of the page',
    );
    expect(extractPageText(10)).toBe('A hotel by');
  });

  it('enough said about itself: no body text', () => {
    const long = 'Description '.repeat(15).trim();
    page({ meta: { 'meta[name="description"]': long }, headings: ['Heading'], body: 'Body' });
    expect(extractPageText(5000)).toBe(`${long} · Heading`);
  });
});
