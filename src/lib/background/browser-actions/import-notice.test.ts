import { describe, expect, it } from 'vitest';
import { t } from '../../i18n';
import type { ListId } from '../../tree/types';
import { listId } from '../../tree/test-tree';
import { importNotice } from './import-notice';

const nothing = { windows: 0, tabs: 0, merged: 0, differed: 0, filled: 0, left: new Map() };
const none = {
  linked: 0,
  locked: 0,
  keptSaved: 0,
  repaired: 0,
  notActive: new Map(),
  loading: new Map(),
};

describe('the notice after an import', () => {
  it('says when nothing new came in', () => {
    expect(importNotice(nothing, none)).toBe(`${t.background.noNewWindows}.`);
  });

  it('says what was added, and only the parts that happened', () => {
    expect(importNotice({ ...nothing, windows: 2, tabs: 5 }, { ...none, linked: 1 })).toBe(
      `${t.background.windowsAdded(2, 5)}, ${t.background.ofThemLinked(1)}.`,
    );
  });

  it('names the lists not active here and says what to do; private ones are only counted', () => {
    const [home, garden, diary] = ['home', 'garden', 'diary'].map(listId) as [
      ListId,
      ListId,
      ListId,
    ];
    const left = new Map([
      [home, 2],
      [diary, 3],
      [garden, 1],
    ]);
    const notActive = new Map([
      [home, 'Home'],
      [garden, 'Garden'],
    ]);
    expect(importNotice({ ...nothing, left }, { ...none, notActive })).toBe(
      `${[
        t.background.noNewWindows,
        t.background.privateEntriesLeft(3),
        t.background.entriesNotActive(2, 'Home'),
        t.background.entriesNotActive(1, 'Garden'),
      ].join(', ')}. ${t.background.notActiveNext(['Home', 'Garden'])}`,
    );
  });

  it('says of lists still being loaded to try again in a moment, beside those not active', () => {
    const [home, garden] = [listId('home'), listId('garden')];
    const left = new Map([
      [home, 2],
      [garden, 1],
    ]);
    const counts = {
      ...none,
      notActive: new Map([[home, 'Home']]),
      loading: new Map([[garden, 'Garden']]),
    };
    expect(importNotice({ ...nothing, left }, counts)).toMatch(
      new RegExp(
        `\\. ${t.background.notActiveNext(['Home'])} ${t.background.stillLoadingNext(['Garden'])}$`,
      ),
    );
  });

  it('names every part in its order', () => {
    const message = importNotice(
      {
        windows: 1,
        tabs: 1,
        merged: 2,
        differed: 3,
        filled: 4,
        left: new Map([[listId('diary'), 5]]),
      },
      { linked: 6, locked: 7, keptSaved: 8, repaired: 9, notActive: new Map(), loading: new Map() },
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
