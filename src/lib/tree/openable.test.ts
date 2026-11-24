import { describe, expect, it } from 'vitest';
import { followableUrl, openableUrl } from './openable';

const OWN = 'chrome-extension://ownid';

describe('addresses Tab-Bat opens by itself', () => {
  it.each([
    ['https://example.com/a?b', true],
    ['http://intranet', true],
    ['file:///C:/notes.txt', true],
    ['ftp://files.example.com', true],
    ['about:blank', true],
    ['about:newtab', true],
    ['chrome://settings', true],
    ['edge://newtab', true],
    [`${OWN}/placeholder.html?url=x`, true],
    ['chrome-extension://otherid/page.html', false],
    ['moz-extension://otherid/page.html', false],
    ['javascript:alert(1)', false],
    ['java\tscript:alert(1)', false],
    [' JavaScript:alert(1)', false],
    ['data:text/html,<script>alert(1)</script>', false],
    ['blob:https://example.com/123', false],
    ['view-source:https://example.com', false],
    ['vbscript:x', false],
    ['not an address', false],
    ['', false],
  ])('%s → %s', (url, open) => {
    expect(openableUrl(url, OWN)).toBe(open);
  });

  it('a tab following a list is only sent to web pages', () => {
    expect(followableUrl('https://example.com')).toBe(true);
    expect(followableUrl('file:///x')).toBe(false);
    expect(followableUrl('chrome://settings')).toBe(false);
    expect(followableUrl('javascript:x')).toBe(false);
  });
});
