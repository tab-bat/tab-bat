import { describe, expect, it } from 'vitest';
import { autoWindowLabel, hostOf, sitesLabel, sitesList, sitesOf } from './labels';
import type { TabNode } from './types';

const tab = (url: string, title = url, active = false): TabNode =>
  ({ id: url + title, type: 'tab', url, title, children: [], active }) as unknown as TabNode;

describe('window labels', () => {
  it('takes the host of web addresses only, without www.', () => {
    expect(hostOf('https://www.heise.de/news')).toBe('heise.de');
    expect(hostOf('http://localhost:3000/')).toBe('localhost');
    expect(hostOf('chrome://newtab/')).toBeUndefined();
    expect(hostOf('file:///C:/x.txt')).toBeUndefined();
    expect(hostOf('kein Link')).toBeUndefined();
  });

  it('lists each site once, the most frequent first', () => {
    const tabs = [
      tab('https://news.ycombinator.com/'),
      tab('https://en.wikipedia.org/wiki/Bat'),
      tab('https://github.com/trending'),
      tab('https://en.wikipedia.org/wiki/Megabat'),
    ];
    expect(sitesOf(tabs).map((s) => s.host)).toEqual([
      'en.wikipedia.org',
      'news.ycombinator.com',
      'github.com',
    ]);
    expect(sitesOf(tabs)[0]!.tab.url).toBe('https://en.wikipedia.org/wiki/Bat');
    expect(sitesLabel(tabs)).toBe('en.wikipedia.org · news.ycombinator.com +1');
    expect(sitesLabel(tabs.slice(1, 2))).toBe('en.wikipedia.org');
  });

  it('labels after the sites, or after the active tab as chosen or without web pages', () => {
    const tabs = [tab('https://a.example/', 'A'), tab('https://b.example/', 'B', true)];
    expect(autoWindowLabel(tabs)).toBe('a.example · b.example');
    expect(autoWindowLabel(tabs, 'favicons')).toBe('a.example · b.example');
    expect(autoWindowLabel(tabs, 'active-tab')).toBe('B');
    expect(autoWindowLabel([tab('chrome://newtab/', 'Neuer Tab')])).toBe('Neuer Tab');
  });

  it('lists all sites for the tooltip, with their number of tabs', () => {
    const tabs = [
      tab('https://news.ycombinator.com/'),
      tab('https://en.wikipedia.org/wiki/Bat'),
      tab('https://github.com/trending'),
      tab('https://en.wikipedia.org/wiki/Megabat'),
      tab('chrome://newtab/'),
    ];
    expect(sitesList(tabs)).toBe('en.wikipedia.org (2)\nnews.ycombinator.com\ngithub.com');
    expect(sitesList([tab('chrome://newtab/')])).toBeUndefined();
  });
});
