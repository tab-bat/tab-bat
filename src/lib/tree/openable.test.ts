import { describe, expect, it } from 'vitest';
import { canOpenPrivately } from '../background/browser-io';
import { readablePage } from '../page-text';
import { droppableUrl } from './dropped-links';
import { hostOf } from './labels';
import { bookmarkableUrl, browserPageUrl, followableUrl, isWebUrl, openableUrl } from './openable';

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
    ['chrome://settings/', true],
    ['chrome://settings/?search=cookies', true],
    ['CHROME://History', true],
    ['chrome://extensions', true],
    ['chrome://downloads', true],
    ['chrome://bookmarks', true],
    ['edge://newtab', true],
    // Browser pages that act as soon as they open, or open on a destructive dialog.
    ['chrome://quit', false],
    ['chrome://restart/', false],
    ['chrome://crash', false],
    ['chrome://hang', false],
    ['chrome://kill', false],
    ['chrome://inducebrowsercrashforrealz', false],
    ['chrome://flags', false],
    ['chrome://settings/clearBrowserData', false],
    ['chrome://settings/resetProfileSettings', false],
    ['edge://settings/clearBrowserData', false],
    ['brave://rewards', false],
    ['about:crash', false],
    ['about:crashparent', false],
    ['about:config', false],
    [`${OWN}/placeholder.html?url=x`, true],
    ['chrome-extension://otherid/page.html', false],
    // Another extension whose id starts with ours.
    ['chrome-extension://ownidX/page.html', false],
    [`${OWN}`, false],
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

  it('the browser pages that do not open by themselves are still known as such', () => {
    expect(browserPageUrl('chrome://quit')).toBe(true);
    expect(browserPageUrl('about:config')).toBe(true);
    expect(browserPageUrl('vivaldi://flags')).toBe(true);
    expect(browserPageUrl('javascript:x')).toBe(false);
    expect(browserPageUrl('https://example.com')).toBe(false);
    expect(browserPageUrl('not an address')).toBe(false);
  });

  it.each([
    ['https://example.com', true],
    ['file:///C:/x.txt', true],
    ['ftp://x', true],
    ['about:config', true],
    ['chrome://quit', true],
    ['chrome-extension://otherid/suspended.html', true],
    ['javascript:alert(1)', false],
    ['java\tscript:alert(1)', false],
    ['\u0001javascript:alert(1)', false],
    [' JavaScript:alert(1)', false],
    ['vbscript:x', false],
    ['data:text/html,x', false],
    ['blob:https://example.com/1', false],
    ['place:sort=8', false],
    ['view-source:https://example.com', false],
    ['not an address', false],
    ['', false],
  ])('bookmark file: %s → %s', (url, taken) => {
    expect(bookmarkableUrl(url)).toBe(taken);
  });

  it('a tab following a list is only sent to web pages', () => {
    expect(followableUrl('https://example.com')).toBe(true);
    expect(followableUrl('file:///x')).toBe(false);
    expect(followableUrl('chrome://settings')).toBe(false);
    expect(followableUrl('javascript:x')).toBe(false);
  });
});

describe('isWebUrl: the one answer to "is this a web address"', () => {
  const ADDRESSES = [
    'https://example.com/a',
    'http://intranet',
    'HTTP://EXAMPLE.COM/',
    'Https://example.com',
    'file:///C:/notes.txt',
    'FILE:///x',
    'ftp://files.example.com',
    'chrome://settings',
    'about:blank',
    'javascript:alert(1)',
    'data:text/html,x',
    'https://',
    'not an address',
    '',
  ];

  it('takes http and https in any case, files only when asked', () => {
    expect(isWebUrl('HTTP://EXAMPLE.COM/')).toBe(true);
    expect(isWebUrl('https://example.com')).toBe(true);
    expect(isWebUrl('file:///x')).toBe(false);
    expect(isWebUrl('FILE:///x', { file: true })).toBe(true);
    expect(isWebUrl('javascript:x', { file: true })).toBe(false);
    expect(isWebUrl('https://')).toBe(false);
    expect(isWebUrl('not an address')).toBe(false);
  });

  it.each(ADDRESSES)('every place that asks gets the same answer: %s', (url) => {
    const web = isWebUrl(url);
    const webOrFile = isWebUrl(url, { file: true });
    expect(followableUrl(url)).toBe(web);
    expect(readablePage(url)).toBe(web);
    expect(hostOf(url) !== undefined).toBe(web);
    expect(canOpenPrivately(url, true)).toBe(web);
    expect(canOpenPrivately(url, false)).toBe(webOrFile);
    expect(droppableUrl(url)).toBe(webOrFile);
  });
});
