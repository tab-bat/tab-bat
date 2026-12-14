import { describe, expect, it } from 'vitest';
import { isBlankPage, isNewTabPage } from './new-tab';

const NEW_TABS = [
  'chrome://newtab/',
  'chrome://new-tab-page/',
  'chrome-search://local-ntp/local-ntp.html',
  'about:newtab',
  'about:home',
  'edge://newtab/',
  'brave://newtab/',
  'vivaldi://newtab/',
  'about:privatebrowsing',
  'chrome://browser/content/blanktab.html',
];

describe('isNewTabPage', () => {
  it('knows the blank new tabs of Chrome, Edge, Brave, Vivaldi and Firefox, also with a query', () => {
    for (const url of NEW_TABS) expect(isNewTabPage(url), url).toBe(true);
    expect(isNewTabPage('chrome://newtab?q=1')).toBe(true);
  });
  it('does not count pages', () => {
    expect(isNewTabPage('https://example.com/')).toBe(false);
    expect(isNewTabPage('chrome://extensions/')).toBe(false);
    expect(isNewTabPage('about:blank')).toBe(false);
    expect(isNewTabPage('')).toBe(false);
  });
});

describe('isBlankPage', () => {
  it('is every new tab, and a tab without an address yet', () => {
    for (const url of [...NEW_TABS, '', 'about:blank']) expect(isBlankPage(url), url).toBe(true);
  });
  it('agrees with isNewTabPage on every new tab', () => {
    for (const url of NEW_TABS) expect(isBlankPage(url)).toBe(isNewTabPage(url));
  });
  it('does not count pages', () => {
    expect(isBlankPage('https://example.com/')).toBe(false);
    expect(isBlankPage('chrome://extensions/')).toBe(false);
    expect(isBlankPage('about:config')).toBe(false);
  });
});
