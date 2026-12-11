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
    expect(en.moved('Work', 3)).toBe('Moved: “Work” and 3 more');
    expect(de.moved('Work', 3)).toBe('Verschoben: „Work“ und 3 weitere');
    expect(en.moved('Work', 0)).toBe('Moved: “Work”');
    expect(de.moved('Work', 0)).toBe('Verschoben: „Work“');
    expect(en.deletedNamed('Work', 1)).toBe('Deleted: “Work” and 1 more');
    expect(de.deletedWithChildren('Work', 0)).toBe('Mit Unter-Tabs gelöscht: „Work“');
    expect(de.withEntries('Farbe ändern', 'Work', 2)).toBe('Farbe ändern: „Work“ und 2 weitere');
    expect(en.tabsOpenedIn('Work', 1)).toBe('1 tab opened in: “Work”');
    expect(de.tabsOpenedIn('Work', 2)).toBe('2 Tabs geöffnet in: „Work“');
  });

  it('every named label starts with what the step did, before the first name', () => {
    // So that a label cut short in a narrow history keeps its verb.
    for (const language of ['en', 'de'] as const) {
      const texts = textsIn(background, language);
      const labels = [
        texts.moved('N', 2),
        texts.copiedNamed('N', 0),
        texts.renamed('N'),
        texts.noteEdited('N'),
        texts.noteInserted('N'),
        texts.pasted('N', 1),
        texts.closedNamed('N', 0),
        texts.deletedNamed('N', 0),
        texts.deletedWithChildren('N', 0),
        texts.closedOrDeletedNamed('N', 3),
        texts.opened('N', 0),
        texts.mergedInto('N'),
        texts.flattened('N'),
        texts.movedToNewWindow('N', 0),
        texts.grouped('N', 0),
        texts.tabClosed('N'),
        texts.privateUpdated('N'),
        texts.tabsOpenedIn('N', 2),
        texts.withEntries('Pin', 'N', 0),
      ];
      for (const label of labels) expect(label).toMatch(/^[^“„"]+: [“„]N[”“]/);
    }
  });
});
