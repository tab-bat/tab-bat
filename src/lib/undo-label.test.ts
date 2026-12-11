import { describe, expect, it } from 'vitest';
import { textsIn } from './i18n/define';
import background from './i18n/messages/background';
import { listId } from './tree/test-tree';
import { MAIN_LIST } from './tree/types';
import {
  isNamedStep,
  LABEL_NAME_MAX,
  labelListsOf,
  namedLabel,
  NAMED_STEPS,
  shortName,
} from './undo-label';

const moved = (name: string, more: number) => `Moved “${name}”${more > 0 ? ` +${more}` : ''}`;

describe('the labels of undo steps that name their entries', () => {
  it('one name, or one name and how many more', () => {
    expect(namedLabel(moved, 'Move', ['Work'])).toBe('Moved “Work”');
    expect(namedLabel(moved, 'Move', ['Work', 'a', 'b', 'c'])).toBe('Moved “Work” +3');
  });

  it('without any name, the label as before', () => {
    expect(namedLabel(moved, 'Move', [])).toBe('Move');
    expect(namedLabel(moved, 'Move', ['', ' \n '])).toBe('Move');
  });

  it('the first name that says anything, the others counted', () => {
    expect(namedLabel(moved, 'Move', ['', 'Work', 'x'])).toBe('Moved “Work” +2');
  });

  it('a name on one line, cut with "…" when long', () => {
    expect(shortName('  Two\n lines\t here ')).toBe('Two lines here');
    const long = 'x'.repeat(LABEL_NAME_MAX + 20);
    const cut = shortName(long);
    expect([...cut]).toHaveLength(LABEL_NAME_MAX);
    expect(cut.endsWith('…')).toBe(true);
    expect(shortName('x'.repeat(LABEL_NAME_MAX))).toBe('x'.repeat(LABEL_NAME_MAX));
    // Not in the middle of a character outside the basic plane.
    expect(shortName('🦇'.repeat(LABEL_NAME_MAX + 1))).toBe(`${'🦇'.repeat(LABEL_NAME_MAX - 1)}…`);
  });

  it('the lists of the entries named, each once, and none when nothing is named', () => {
    const vault = listId('vault');
    expect(labelListsOf([MAIN_LIST, vault, MAIN_LIST])).toEqual({ labelLists: [MAIN_LIST, vault] });
    expect(labelListsOf([])).toEqual({});
  });

  it('knows the steps a view may ask to name, and nothing else', () => {
    for (const step of NAMED_STEPS) expect(isNamedStep(step)).toBe(true);
    for (const value of ['move', 'Moved', '', undefined, null, 1, {}]) {
      expect(isNamedStep(value)).toBe(false);
    }
  });

  it('in English and German: typographic quotes and the count of the others', () => {
    const en = textsIn(background, 'en');
    const de = textsIn(background, 'de');
    expect(en.moved('Work', 3)).toBe('Moved “Work” and 3 more');
    expect(de.moved('Work', 3)).toBe('„Work“ und 3 weitere verschoben');
    expect(en.moved('Work', 0)).toBe('Moved “Work”');
    expect(de.moved('Work', 0)).toBe('„Work“ verschoben');
    expect(en.deletedMany('Work', 1)).toBe('“Work” and 1 more deleted');
    expect(de.withEntries('Farbe ändern', 'Work', 2)).toBe('Farbe ändern: „Work“ und 2 weitere');
    expect(en.tabsOpenedIn('Work', 1)).toBe('1 tab opened in “Work”');
    expect(de.tabsOpenedIn('Work', 2)).toBe('2 Tabs in „Work“ geöffnet');
  });
});
