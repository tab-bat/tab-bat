import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pageOf, PAGES, SECTION_PAGE } from './pages';

const FILES = [
  'pages/SettingsPage',
  'pages/DataPage',
  'pages/AdvancedPage',
  'Lists',
  'SyncSettings',
  'ServerSettings',
  'WaitingSettings',
  'ResetSettings',
];
const source = FILES.map((name) =>
  readFileSync(`src/entrypoints/options/${name}.svelte`, 'utf8'),
).join('\n');

describe('the pages of the settings', () => {
  it('shows a page by its own hash, or the page of a section', () => {
    expect(pageOf('#data')).toBe('data');
    expect(pageOf('#shortcuts')).toBe('shortcuts');
    expect(pageOf('#news')).toBe('news');
    expect(pageOf('#sync')).toBe('data');
    expect(pageOf('#labs')).toBe('advanced');
    expect(pageOf('#search')).toBe('settings');
  });

  it('shows the developer menu only where it is shown, else the first page', () => {
    expect(pageOf('#developer', true)).toBe('developer');
    expect(pageOf('#developer')).toBe('settings');
    expect(pageOf('#developer', false)).toBe('settings');
    expect(pageOf('#data', true)).toBe('data');
  });

  it('shows the first page for no hash, an unknown one, or a name every object has', () => {
    expect(pageOf('')).toBe('settings');
    expect(pageOf('#usage')).toBe('settings');
    expect(pageOf('#constructor')).toBe('settings');
    expect(pageOf('#%E0%A4%A')).toBe('settings');
  });

  it('knows every section a link points to, and each is on the page', () => {
    for (const section of Object.keys(SECTION_PAGE)) {
      expect(source, section).toMatch(new RegExp(`id="${section}"`));
    }
    expect(PAGES).toEqual(['settings', 'data', 'advanced', 'shortcuts', 'news', 'developer']);
  });

  it('every link from elsewhere to a section has its page', () => {
    for (const section of ['lists', 'sync', 'transfer-waiting']) {
      expect(Object.keys(SECTION_PAGE), section).toContain(section);
    }
  });
});
