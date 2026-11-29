import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { freshRequest, HELP_FOR_SECTION, HELP_PARTS, shownHelpParts } from './help-links';

describe('the parts the help shows', () => {
  it('leaves Labs out while there is no experiment, as the settings do', () => {
    expect(shownHelpParts(0)).not.toContain('labs');
    expect(shownHelpParts(0)).toHaveLength(HELP_PARTS.length - 1);
    expect(shownHelpParts(1)).toEqual([...HELP_PARTS]);
  });
});

describe('links from the settings to the help', () => {
  it('every part a link points to is in the help', () => {
    const help = readFileSync('src/entrypoints/tree/Help.svelte', 'utf8');
    for (const part of HELP_PARTS) expect(help, part).toContain(`id="help-${part}"`);
    for (const part of Object.values(HELP_FOR_SECTION)) expect(HELP_PARTS).toContain(part);
  });

  it('every section a link is for is in the settings', () => {
    const pages = [
      'pages/SettingsPage',
      'pages/DataPage',
      'pages/AdvancedPage',
      'Lists',
      'SyncSettings',
    ]
      .map((name) => readFileSync(`src/entrypoints/options/${name}.svelte`, 'utf8'))
      .join('\n');
    for (const section of Object.keys(HELP_FOR_SECTION)) {
      expect(pages, section).toMatch(new RegExp(`id="${section}"`));
    }
  });

  it('acts only on a fresh request', () => {
    expect(freshRequest({ part: 'lists', at: 1000 }, 2000)).toBe(true);
    expect(freshRequest({ part: 'lists', at: 1000 }, 60_000)).toBe(false);
    expect(freshRequest(null, 0)).toBe(false);
    expect(freshRequest({ part: 'gone' as never, at: 1000 }, 1000)).toBe(false);
  });
});
