import { describe, expect, it } from 'vitest';
import { isNewTabPage } from './new-tab';

describe('isNewTabPage', () => {
  it('knows the blank new tabs of Chrome, Edge, Brave and Firefox', () => {
    for (const url of ['chrome://newtab/', 'about:newtab', 'about:home', 'edge://newtab/']) {
      expect(isNewTabPage(url), url).toBe(true);
    }
  });
  it('does not count pages', () => {
    expect(isNewTabPage('https://example.com/')).toBe(false);
    expect(isNewTabPage('chrome://extensions/')).toBe(false);
    expect(isNewTabPage('about:blank')).toBe(false);
    expect(isNewTabPage('')).toBe(false);
  });
});
