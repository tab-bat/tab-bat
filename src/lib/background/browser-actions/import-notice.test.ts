import { describe, expect, it } from 'vitest';
import { t } from '../../i18n';
import { importNotice } from './import-notice';

const nothing = { windows: 0, tabs: 0, merged: 0, differed: 0, filled: 0, left: 0 };
const none = { linked: 0, locked: 0, keptSaved: 0, repaired: 0 };

describe('the notice after an import', () => {
  it('says when nothing new came in', () => {
    expect(importNotice(nothing, none)).toBe(`${t.background.noNewWindows}.`);
  });

  it('says what was added, and only the parts that happened', () => {
    expect(importNotice({ ...nothing, windows: 2, tabs: 5 }, { ...none, linked: 1 })).toBe(
      `${t.background.windowsAdded(2, 5)}, ${t.background.ofThemLinked(1)}.`,
    );
  });

  it('names every part in its order', () => {
    const message = importNotice(
      { windows: 1, tabs: 1, merged: 2, differed: 3, filled: 4, left: 5 },
      { linked: 6, locked: 7, keptSaved: 8, repaired: 9 },
    );
    expect(message).toBe(
      [
        t.background.windowsAdded(1, 1),
        t.background.ofThemLinked(6),
        t.background.alreadyPresent(2),
        t.background.twinsDiffer(3),
        t.background.tabsFilledIn(4),
        t.background.privateListsLocked(7),
        t.background.privateEntriesLeft(5),
        t.background.archivedKeptSaved(8),
        t.background.entriesRepaired(9),
      ].join(', ') + '.',
    );
  });
});
