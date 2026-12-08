import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from './i18n';
import {
  BADGE_COUNT_COLOR,
  BADGE_PROBLEM_COLOR,
  badgeOf,
  countText,
  openTabCount,
  type BadgeInputs,
} from './toolbar-badge';
import { TestTree } from './tree/test-tree';

const known: BadgeInputs = {
  saveFailing: false,
  syncProblem: false,
  showSync: true,
  showTabs: false,
  openTabs: 12,
};
const problem = expect.objectContaining({ text: '!', color: BADGE_PROBLEM_COLOR });

describe('the toolbar badge', () => {
  it('is empty by default (no problem, no count)', () => {
    expect(badgeOf(known)).toEqual({ text: '' });
  });

  it('shows "!" when the sync needs attention, only if so set', () => {
    expect(badgeOf({ ...known, syncProblem: true })).toEqual(problem);
    expect(badgeOf({ ...known, syncProblem: true, showSync: false })).toEqual({ text: '' });
  });

  it('shows the number of open tabs, only if so set', () => {
    expect(badgeOf({ ...known, showTabs: true })).toEqual({
      text: '12',
      color: BADGE_COUNT_COLOR,
    });
    // No tabs: nothing rather than a 0.
    expect(badgeOf({ ...known, showTabs: true, openTabs: 0 })).toEqual({ text: '' });
  });

  it('"!" wins over the count', () => {
    expect(badgeOf({ ...known, showTabs: true, syncProblem: true })).toEqual(problem);
    expect(badgeOf({ ...known, showTabs: true, saveFailing: true })).toEqual(problem);
  });

  it('a failed save shows "!" whatever the settings say, even before they are read', () => {
    expect(badgeOf({ ...known, saveFailing: true, showSync: false })).toEqual(problem);
    expect(
      badgeOf({
        saveFailing: true,
        syncProblem: undefined,
        showSync: undefined,
        showTabs: undefined,
        openTabs: undefined,
      }),
    ).toEqual(problem);
  });

  it('stays as it is while what decides it is unknown', () => {
    expect(badgeOf({ ...known, showSync: undefined })).toBeUndefined();
    expect(badgeOf({ ...known, syncProblem: undefined })).toBeUndefined();
    expect(badgeOf({ ...known, showTabs: undefined })).toBeUndefined();
    expect(badgeOf({ ...known, showTabs: true, openTabs: undefined })).toBeUndefined();
    // Not asked: the sync switched off for the badge, the count off.
    expect(badgeOf({ ...known, showSync: false, syncProblem: undefined })).toEqual({ text: '' });
    expect(badgeOf({ ...known, openTabs: undefined })).toEqual({ text: '' });
  });
});

describe('the tooltip with the "!"', () => {
  afterEach(() => setLocale('en'));
  const titleOf = (inputs: Partial<BadgeInputs>) => badgeOf({ ...known, ...inputs })?.title;

  it('names the storage locations with a problem, by their kind', () => {
    expect(titleOf({ syncProblem: true, syncPlaces: ['webdav', 'server', 'lists'] })).toBe(
      'Sync problem: WebDAV, Tab-Bat server, Lists. The sync icon in the Tab-Bat window says more.',
    );
    expect(titleOf({ syncProblem: true, syncPlaces: ['local'] })).toContain(
      'Sync problem: Local folder.',
    );
    // A problem no place names still says there is one.
    expect(titleOf({ syncProblem: true })).toBe(
      'Sync problem. The sync icon in the Tab-Bat window says more.',
    );
  });

  it('says a failed save, with the sync’s problem when that is shown too', () => {
    expect(titleOf({ saveFailing: true })).toBe(
      'Saving failed. Tab-Bat keeps the changes and tries again.',
    );
    expect(titleOf({ saveFailing: true, syncProblem: true, syncPlaces: ['webdav'] })).toBe(
      'Saving failed. Tab-Bat keeps the changes and tries again.\nSync problem: WebDAV. The sync icon in the Tab-Bat window says more.',
    );
    // The "!" for the sync switched off, or its state not read yet: the save only.
    expect(titleOf({ saveFailing: true, syncProblem: true, showSync: false })).not.toContain(
      'Sync',
    );
    expect(titleOf({ saveFailing: true, syncProblem: undefined })).not.toContain('Sync');
  });

  it('is the default one without the "!"', () => {
    expect(titleOf({})).toBeUndefined();
    expect(titleOf({ showTabs: true })).toBeUndefined();
    expect(titleOf({ syncProblem: true, showSync: false, showTabs: true })).toBeUndefined();
  });

  it('is in German too', () => {
    setLocale('de');
    expect(titleOf({ syncProblem: true, syncPlaces: ['local', 'server'] })).toBe(
      'Problem beim Abgleich: Lokaler Ordner, Tab-Bat-Server. Mehr sagt das Abgleich-Symbol im Tab-Bat-Fenster.',
    );
    expect(titleOf({ saveFailing: true })).toContain('Speichern fehlgeschlagen.');
  });
});

describe('the count on the badge', () => {
  it('is exact up to 999, then in thousands, at most 99k+', () => {
    expect(countText(0)).toBe('0');
    expect(countText(7)).toBe('7');
    expect(countText(999)).toBe('999');
    expect(countText(1000)).toBe('1k');
    expect(countText(6123)).toBe('6k');
    expect(countText(99_999)).toBe('99k');
    expect(countText(100_000)).toBe('99k+');
  });
});

describe('the open tabs counted', () => {
  it('are the tabs open in the browser, not the saved ones or windows', () => {
    const tree = new TestTree();
    tree.window('w1', { chromeWindowId: 1 });
    tree.tab('a', 'w1', { chromeTabId: 10 });
    tree.tab('b', 'a', { chromeTabId: 11 });
    tree.window('w2');
    tree.tab('c', 'w2');
    expect(openTabCount(tree.nodes.values())).toBe(2);
    expect(openTabCount([])).toBe(0);
  });
});
