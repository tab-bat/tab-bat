import { describe, expect, it } from 'vitest';
import {
  findSettings,
  settingWords,
  type SettingMatch,
  type SettingTexts,
  type SynonymGroup,
  type TextPiece,
} from './settings-search';

const setting = (
  label: string,
  place: string[] = ['Settings'],
  details: string[] = [],
): SettingTexts => ({ label, place, details });

const settings = [
  setting('Appearance', ['Settings']),
  setting('Colors', ['Settings', 'Appearance'], ['Like the system', 'Dark', 'Light']),
  setting('Language', ['Settings', 'Appearance'], ['English', 'Reloads the page. Menus stay.']),
  setting('Storage location', ['Data'], ['Your lists sync through it.']),
  setting('Darken the archive', ['Settings']),
];
const synonyms: SynonymGroup[] = [
  { typed: ['sync', 'cloud'], means: ['storage location'] },
  { typed: ['theme', 'night'], means: ['colors'] },
];

const names = (query: string, texts = settings, others = synonyms) =>
  findSettings(texts, query, others).map(({ index }) => texts[index]!.label);
const marked = (pieces: TextPiece[] | undefined) =>
  pieces?.map(({ text, hit }) => (hit ? `[${text}]` : text)).join('');
const only = (texts: SettingTexts, query: string): SettingMatch =>
  findSettings([texts], query, synonyms)[0]!;

describe('settingWords', () => {
  it('separates at spaces and signs, without case and accents, each word once', () => {
    expect(settingWords('  Größe  CAFÉ, café “Tab-Bat” ')).toEqual([
      'grosse',
      'cafe',
      'tab',
      'bat',
    ]);
    expect(settingWords(' … ')).toEqual([]);
    expect(settingWords('constructor')).toEqual(['constructor']);
  });
});

describe('findSettings', () => {
  it('finds by name, option and hint, in any case', () => {
    expect(names('LANG')).toEqual(['Language']);
    expect(names('english')).toEqual(['Language']);
    expect(names('menus')).toEqual(['Language']);
  });

  it('nothing typed, only signs or a word nowhere: nothing', () => {
    expect(names('')).toEqual([]);
    expect(names('  ')).toEqual([]);
    expect(names('…')).toEqual([]);
    expect(names('elephant')).toEqual([]);
    expect(findSettings([], 'colors')).toEqual([]);
  });

  it('every word has to be there, also spread over name, hints and place', () => {
    expect(names('appearance language')).toEqual(['Language']);
    expect(names('colors dark')).toEqual(['Colors']);
    expect(names('colors elephant')).toEqual([]);
  });

  it('the place alone finds nothing: the section itself does', () => {
    expect(names('appearance')).toEqual(['Appearance']);
    expect(names('data')).toEqual([]);
  });

  it('the name comes before an option or a hint, its beginning before its middle', () => {
    expect(names('dark')).toEqual(['Darken the archive', 'Colors']);
    const texts = [
      setting('Research'),
      setting('In the search'),
      setting('Other', [], ['search']),
      setting('Search'),
    ];
    expect(names('search', texts)).toEqual(['Search', 'In the search', 'Research', 'Other']);
    expect(names('list', [setting('New list'), setting('Lists')])).toEqual(['Lists', 'New list']);
  });

  it('those alike stay in the order of the page', () => {
    const texts = [setting('Tabs b'), setting('Tabs a'), setting('Tabs c')];
    expect(names('tabs', texts)).toEqual(['Tabs b', 'Tabs a', 'Tabs c']);
  });

  it('umlauts and accents: as they are, left out or spelled out', () => {
    const texts = [setting('Tastenkürzel'), setting('Größe'), setting('Café')];
    for (const query of ['Tastenkürzel', 'tastenkurzel', 'TASTENKUERZEL', 'kürzel']) {
      expect(names(query, texts), query).toEqual(['Tastenkürzel']);
    }
    for (const query of ['größe', 'grosse', 'groesse', 'GRÖSSE']) {
      expect(names(query, texts), query).toEqual(['Größe']);
    }
    expect(names('cafe', texts)).toEqual(['Café']);
  });

  it('a synonym finds what the page says instead, also by its beginning, in names only', () => {
    expect(names('cloud')).toEqual(['Storage location']);
    expect(names('clo')).toEqual(['Storage location']);
    expect(names('cl')).toEqual([]);
    expect(names('theme')).toEqual(['Colors']);
    // Meant as a whole, it comes before a name that happens to begin with the word.
    expect(names('cloud', [setting('Clouds'), setting('Storage location')])).toEqual([
      'Storage location',
      'Clouds',
    ]);
    expect(names('cloud', [setting('Backup', [], ['Goes to a storage location.'])])).toEqual([]);
    expect(names('cloud', settings, [])).toEqual([]);
  });

  it('marks the words in the name, or what the synonym stands for', () => {
    expect(marked(only(setting('Storage location'), 'cloud').label)).toBe('[Storage location]');
    expect(marked(only(setting('Show the name'), 'the na').label)).toBe('Show [the] [na]me');
    expect(marked(only(setting('Maße größer'), 'masse groess').label)).toBe('[Maße] [größ]er');
    expect(only(setting('Show the name'), 'show').detail).toBeUndefined();
  });

  it('marks a letter that stands for two as a whole', () => {
    expect(marked(only(setting('Größe'), 'gros').label)).toBe('[Größ]e');
  });

  it('shows the option or the sentence that holds what the name does not', () => {
    expect(marked(only(settings[1]!, 'colors dark').detail)).toBe('[Dark]');
    expect(marked(only(settings[2]!, 'menus').detail)).toBe('[Menus] stay.');
    const two = setting('X', [], ['One here.', 'None. Both one and two. Two.']);
    expect(marked(only(two, 'one two').detail)).toBe('Both [one] and [two].');
  });
});
