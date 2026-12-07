import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HELP_PARTS } from './help-links';
import { t } from './i18n';
import { textsIn } from './i18n/define';
import { LOCALES } from './i18n/locale';
import newsMessages from './i18n/messages/news';
import {
  allNews,
  forgetShown,
  milestoneOf,
  newsSince,
  newsUntil,
  milestoneBefore,
  NOTHING_TO_SHOW,
  pendingAfterUpdate,
  pendingRange,
  rangeChoices,
  rangeFits,
  rangePending,
  rememberUpdate,
  versionParts,
  withSamples,
  type NewsCatalog,
  type NewsEntry,
} from './news';
import devMenuMessages from './i18n/messages/devMenu';
import type { StoredValue } from './settings';

const entry = (title: string, only?: NewsEntry['only']): NewsEntry => ({
  title,
  text: `${title}.`,
  ...(only ? { only } : {}),
});

const CATALOG: NewsCatalog = {
  '1.1': [entry('Close others'), entry('Containers', 'firefox')],
  '1.2': NOTHING_TO_SHOW,
  '1.3': [entry('Side by side', 'chrome')],
  '2.0': [entry('Two')],
};

/** A stored value in memory, as `storage.defineItem` gives one. */
function stored(value: unknown): StoredValue<string | null> & { value: unknown; writes: number } {
  const item = {
    value,
    writes: 0,
    getValue: () => Promise.resolve(item.value as string | null),
    setValue: (next: string | null) => {
      item.value = next;
      item.writes++;
      return Promise.resolve();
    },
  };
  return item;
}

describe('versions', () => {
  it('reads a version or a milestone, nothing else', () => {
    expect(versionParts('1.1.0')).toEqual([1, 1, 0]);
    expect(versionParts('1.10')).toEqual([1, 10, 0]);
    expect(versionParts('1.1.0-dev')).toBeUndefined();
    expect(versionParts('1')).toBeUndefined();
    expect(versionParts('')).toBeUndefined();
    expect(versionParts(11)).toBeUndefined();
    expect(versionParts(null)).toBeUndefined();
    expect(versionParts('1234567.0.0')).toBeUndefined();
    expect(milestoneOf('1.1.3')).toBe('1.1');
    expect(milestoneOf('one')).toBeUndefined();
  });
});

describe('what is stored after an update', () => {
  it('the version updated from, when the update reaches a new milestone', () => {
    expect(pendingAfterUpdate(null, '1.0.0', '1.1.0')).toBe('1.0.0');
    expect(pendingAfterUpdate(null, '1.0.4', '1.1.2')).toBe('1.0.4');
    expect(pendingAfterUpdate(null, '1.9.0', '2.0.0')).toBe('1.9.0');
  });

  it('nothing for a patch, the same version again (a reload) or a step back', () => {
    expect(pendingAfterUpdate(null, '1.1.0', '1.1.1')).toBeNull();
    expect(pendingAfterUpdate(null, '1.1.0', '1.1.0')).toBeNull();
    expect(pendingAfterUpdate(null, '1.2.0', '1.1.0')).toBeNull();
    expect(pendingAfterUpdate(null, '2.0.0', '1.9.0')).toBeNull();
  });

  it('nothing without a version updated from, or with one that is not a version', () => {
    expect(pendingAfterUpdate(null, undefined, '1.1.0')).toBeNull();
    expect(pendingAfterUpdate(null, 'one', '1.1.0')).toBeNull();
    expect(pendingAfterUpdate('1.0.0', undefined, '1.1.0')).toBe('1.0.0');
  });

  it('two updates before the line was shown: the older version stays, so nothing is skipped', () => {
    expect(pendingAfterUpdate('1.0.0', '1.1.0', '1.2.0')).toBe('1.0.0');
    // A patch on top keeps what waits.
    expect(pendingAfterUpdate('1.0.0', '1.1.0', '1.1.1')).toBe('1.0.0');
    // Within the same milestone the newer one does as well: the same news.
    expect(pendingAfterUpdate('1.0.0', '1.0.2', '1.1.0')).toBe('1.0.2');
  });

  it('replaces a stored value that is not a version', () => {
    expect(pendingAfterUpdate(42, '1.0.0', '1.1.0')).toBe('1.0.0');
    expect(pendingAfterUpdate({ version: '0.1.0' }, '1.0.0', '1.1.0')).toBe('1.0.0');
    expect(pendingAfterUpdate('__proto__', '1.1.0', '1.1.1')).toBeNull();
  });

  it('is written in one edit, and not at all when nothing changes', async () => {
    const item = stored(null);
    await rememberUpdate(item, '1.0.0', '1.1.0');
    expect(item.value).toBe('1.0.0');
    await rememberUpdate(item, '1.1.0', '1.1.1');
    expect(item.value).toBe('1.0.0');
    expect(item.writes).toBe(1);
  });

  it('is forgotten after the line was shown, unless an older update came meanwhile', async () => {
    const item = stored('1.0.0');
    await forgetShown(item, '1.0.0');
    expect(item.value).toBeNull();
    const older = stored('0.9.0');
    await forgetShown(older, '1.0.0');
    expect(older.value).toBe('0.9.0');
  });
});

describe('the news since a version', () => {
  it('every milestone after the one updated from up to this one, newest first', () => {
    expect(newsSince('1.0.0', '2.0.0', CATALOG, 'chrome')).toEqual([
      { milestone: '2.0', entries: [entry('Two')] },
      { milestone: '1.3', entries: [entry('Side by side', 'chrome')] },
      { milestone: '1.1', entries: [entry('Close others')] },
    ]);
  });

  it('only what this browser has; a milestone left with nothing is left out', () => {
    expect(newsSince('1.0.0', '1.3.0', CATALOG, 'firefox')).toEqual([
      { milestone: '1.1', entries: [entry('Close others'), entry('Containers', 'firefox')] },
    ]);
  });

  it('nothing for a patch, a milestone with nothing to show, or a step back', () => {
    expect(newsSince('1.1.0', '1.1.5', CATALOG, 'chrome')).toEqual([]);
    expect(newsSince('1.1.3', '1.2.0', CATALOG, 'chrome')).toEqual([]);
    expect(newsSince('2.0.0', '1.1.0', CATALOG, 'chrome')).toEqual([]);
  });

  it('nothing for a version that is not one', () => {
    expect(newsSince('one', '1.1.0', CATALOG, 'chrome')).toEqual([]);
    expect(newsSince(null, '1.1.0', CATALOG, 'chrome')).toEqual([]);
    expect(newsSince('1.0.0', 'dev', CATALOG, 'chrome')).toEqual([]);
    expect(newsSince('1.0.0', '1.1.0', { soon: [entry('x')] }, 'chrome')).toEqual([]);
  });
});

describe('a range the developer menu sets', () => {
  it('reads the version updated from, or a range from one version to another', () => {
    expect(pendingRange('1.0.0')).toEqual({ from: '1.0.0' });
    expect(pendingRange(rangePending('1.0', '1.1'))).toEqual({ from: '1.0', until: '1.1' });
    expect(rangePending('1.0.0', '1.1.0')).toBe('1.0.0>1.1.0');
  });

  it('nothing else', () => {
    for (const value of [null, undefined, 42, '', 'one', '1.0>', '>1.1', '1.0>1.1>1.2', '1.0>x']) {
      expect(pendingRange(value), String(value)).toBeUndefined();
    }
  });

  it('a range goes forward, from milestone to milestone', () => {
    expect(rangeFits('1.0', '1.1')).toBe(true);
    expect(rangeFits('1.1', '1.1')).toBe(false);
    expect(rangeFits('1.1.0', '1.1.4')).toBe(false);
    expect(rangeFits('1.2', '1.1')).toBe(false);
    expect(rangeFits('x', '1.1')).toBe(false);
    expect(rangeFits('1.0', 'x')).toBe(false);
  });

  it('offers the milestone before the first with news, and each with news, oldest first', () => {
    expect(rangeChoices(CATALOG)).toEqual(['1.0', '1.1', '1.2', '1.3', '2.0']);
    expect(rangeChoices({ '2.0': NOTHING_TO_SHOW, soon: [] })).toEqual(['2.0']);
    expect(rangeChoices({})).toEqual([]);
    expect(milestoneBefore('1.1.3')).toBe('1.0');
    expect(milestoneBefore('2.0.0')).toBeUndefined();
    expect(milestoneBefore('dev')).toBeUndefined();
  });

  it('the line ends at the version after an update, where it says for a range', () => {
    expect(newsUntil({ from: '1.0.0' }, '1.1.0')).toBe('1.1.0');
    // Also past the version running: a milestone's news seen before its release.
    expect(newsUntil({ from: '1.0', until: '1.2' }, '1.1.0')).toBe('1.2');
    expect(newsUntil({ from: '1.0', until: '1.1' }, '1.3.0')).toBe('1.1');
    // An update stored as a version reaches the version running only.
    expect(newsSince('1.0.0', newsUntil({ from: '1.0.0' }, '1.1.0'), CATALOG, 'chrome')).toEqual(
      newsSince('1.0.0', '1.1.0', CATALOG, 'chrome'),
    );
  });

  it('a patch keeps the range; a real update to a new milestone takes its place', () => {
    const range = rangePending('1.0', '1.1');
    expect(pendingAfterUpdate(range, '1.1.0', '1.1.1')).toBe(range);
    expect(pendingAfterUpdate(range, undefined, '1.1.0')).toBe(range);
    expect(pendingAfterUpdate(range, '1.1.0', '1.2.0')).toBe('1.1.0');
    // Older than the update, it would still end where it said: the update's own news first.
    expect(pendingAfterUpdate(rangePending('0.9', '1.0'), '1.1.0', '1.2.0')).toBe('1.1.0');
  });
});

describe('all the news, for the help', () => {
  it('every milestone with news for this browser, newest first', () => {
    expect(allNews(CATALOG, 'chrome')).toEqual([
      { milestone: '2.0', entries: [entry('Two')] },
      { milestone: '1.3', entries: [entry('Side by side', 'chrome')] },
      { milestone: '1.1', entries: [entry('Close others')] },
    ]);
    expect(allNews(CATALOG, 'firefox')).toEqual([
      { milestone: '2.0', entries: [entry('Two')] },
      { milestone: '1.1', entries: [entry('Close others'), entry('Containers', 'firefox')] },
    ]);
  });

  it('nothing for a catalog without news, or with names that are not milestones', () => {
    expect(allNews({}, 'chrome')).toEqual([]);
    expect(allNews({ '1.1': NOTHING_TO_SHOW, soon: [entry('x')] }, 'chrome')).toEqual([]);
  });
});

describe('the sample news of the developer menu', () => {
  const SAMPLES: NewsCatalog = {
    '0.98': [entry('Sample: one'), entry('Sample: two')],
    '0.99': [entry('Sample: three')],
    '1.1': [entry('Sample: not taken')],
  };

  it('only while switched on: two more milestones, a range over several of them', () => {
    expect(withSamples(CATALOG, SAMPLES, false)).toBe(CATALOG);
    const both = withSamples(CATALOG, SAMPLES, true);
    expect(Object.keys(both).sort()).toEqual(['0.98', '0.99', '1.1', '1.2', '1.3', '2.0']);
    // From 0.98 to 1.1: two milestones in the line.
    expect(newsSince('0.98', '1.1.0', both, 'chrome').map(({ milestone }) => milestone)).toEqual([
      '1.1',
      '0.99',
    ]);
    expect(rangeChoices(both)).toEqual(['0.97', '0.98', '0.99', '1.0', '1.1', '1.2', '1.3', '2.0']);
  });

  it('a real milestone keeps its own news', () => {
    expect(withSamples(CATALOG, SAMPLES, true)['1.1']).toBe(CATALOG['1.1']);
  });

  it('anything stored but true is off', () => {
    for (const stored of [undefined, null, 'true', 1, {}, [true]]) {
      expect(withSamples(CATALOG, SAMPLES, stored), JSON.stringify(stored)).toBe(CATALOG);
    }
  });

  it('are made up, titled as samples, the same in every language, and not real milestones', () => {
    const catalogs = LOCALES.map((language) => textsIn(devMenuMessages, language).sampleNews);
    const real = textsIn(newsMessages, 'en').milestones;
    for (const catalog of catalogs) {
      expect(Object.keys(catalog)).toEqual(['0.98', '0.99']);
      for (const [milestone, news] of Object.entries(catalog)) {
        expect(Object.hasOwn(real, milestone), milestone).toBe(false);
        expect(news).not.toBe(NOTHING_TO_SHOW);
        if (news === NOTHING_TO_SHOW) continue;
        expect(news.length).toBeGreaterThanOrEqual(2);
        for (const { title, help } of news) {
          expect(title).toMatch(/^(Sample|Beispiel): /);
          if (help) expect(HELP_PARTS).toContain(help);
        }
      }
    }
  });
});

describe('the news of each milestone (src/lib/i18n/messages/news.ts)', () => {
  const version = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
  const catalogs = LOCALES.map((language) => textsIn(newsMessages, language).milestones);

  it('the milestone in package.json has its entry: news, or explicitly nothing to show', () => {
    const milestone = milestoneOf(version)!;
    for (const catalog of catalogs) {
      expect(Object.hasOwn(catalog, milestone), `news for ${milestone}`).toBe(true);
      const news = catalog[milestone as keyof typeof catalog];
      expect(news === NOTHING_TO_SHOW || news.length > 0, `news for ${milestone}`).toBe(true);
    }
  });

  it('every language has the same milestones and the same news, with title and text', () => {
    const shape = (catalog: NewsCatalog) =>
      Object.entries(catalog).map(([milestone, news]) => [
        milestone,
        news === NOTHING_TO_SHOW ? news : news.map(({ help, only }) => ({ help, only })),
      ]);
    for (const catalog of catalogs) {
      expect(shape(catalog)).toEqual(shape(catalogs[0]!));
      for (const [milestone, news] of Object.entries(catalog)) {
        expect(versionParts(milestone), milestone).toBeDefined();
        expect(milestone).toBe(milestoneOf(milestone));
        if (news === NOTHING_TO_SHOW) continue;
        for (const { title, text, help } of news) {
          expect(title.trim().length).toBeGreaterThan(0);
          expect(text.trim().length).toBeGreaterThan(title.length / 2);
          if (help) expect(HELP_PARTS).toContain(help);
        }
      }
    }
  });

  it('the line names one or several milestones', () => {
    expect(t.news.newIn('1.1', '1.1')).toBe('New in 1.1:');
    expect(t.news.newIn('1.1', '1.3')).toBe('New in 1.1 to 1.3:');
  });
});
