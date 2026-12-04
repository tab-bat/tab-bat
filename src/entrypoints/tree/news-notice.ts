/**
 * The line "New in 1.1: …" at the top of the tree (decision 0020): which news to show, read
 * from the version stored after an update, and forgetting it once the line was shown. The
 * line itself is News.svelte.
 */
import { t } from '@/lib/i18n';
import {
  forgetShown,
  newsSince,
  pendingRange,
  rangeFits,
  withSamples,
  type MilestoneShown,
  type NewsCatalog,
} from '@/lib/news';
import { isFirefox } from '@/lib/platform';
import { devNewsSamplesSetting, newsPendingSetting, type StoredValue } from '@/lib/settings';

/** What the line reads and uses; the browser's and the stored ones in the tree window. */
export interface NewsDeps {
  pending: StoredValue<string | null> & {
    watch: (callback: (value: string | null) => void) => () => void;
  };
  /** The version running now. */
  version: string;
  /** The news of every milestone: read once per check. */
  catalog: () => NewsCatalog | Promise<NewsCatalog>;
  browserName: 'chrome' | 'firefox';
}

export const NEWS_DEPS: NewsDeps = {
  pending: newsPendingSetting,
  get version() {
    return browser.runtime.getManifest().version;
  },
  catalog: () => newsCatalog(devNewsSamplesSetting),
  browserName: isFirefox ? 'firefox' : 'chrome',
};

/**
 * The news of the interface, with the developer menu's sample milestones while its "Include
 * sample news" is on (decision 0021): for the line and the help's list on this device.
 */
export async function newsCatalog(samples: Pick<StoredValue<boolean>, 'getValue'>) {
  let on: unknown = false;
  try {
    // Stored by the settings page: `withSamples` takes only true.
    on = await samples.getValue();
  } catch {
    // ignore: unknown: the real news only; the samples are for testing.
  }
  return withSamples(t.news.milestones, t.devMenu.sampleNews, on);
}

/** The news the line shows: the version updated from, and each milestone since, newest first. */
export interface NewsShown {
  from: string;
  milestones: MilestoneShown[];
}

/**
 * The news to show now, or undefined. A stored version with nothing to show since (patches
 * only, or milestones that said "nothing to show") is forgotten; a failed read shows nothing
 * and keeps it, for the next view.
 */
export async function readNews(deps: NewsDeps): Promise<NewsShown | undefined> {
  // Stored by an older version or changed outside: checked by `newsSince`.
  let from: unknown;
  try {
    from = await deps.pending.getValue();
  } catch {
    // ignore: unknown: nothing is shown now, and the stored version stays for the next view.
    return undefined;
  }
  if (from === null || from === undefined) return undefined;
  // A range set by the developer menu ends where it says, but never after the version running.
  const range = pendingRange(from);
  const until =
    range?.until !== undefined && !rangeFits(deps.version, range.until)
      ? range.until
      : deps.version;
  const milestones = range
    ? newsSince(range.from, until, await deps.catalog(), deps.browserName)
    : [];
  if (milestones.length > 0 && typeof from === 'string') return { from, milestones };
  await markShown(deps, from);
  return undefined;
}

/**
 * The line was shown (or there was nothing to show): forgotten, so that it does not come
 * again on this device. Only after it is in the page (the work first, the marker last).
 */
export async function markShown(deps: NewsDeps, from: unknown): Promise<void> {
  // ignore: not stored: the line comes once more in the next view, which tries again.
  await forgetShown(deps.pending, from).catch(() => undefined);
}

/** The few words of the line: the titles, in the order of the list. */
export function newsTitles(shown: NewsShown): string {
  return shown.milestones.flatMap(({ entries }) => entries.map((entry) => entry.title)).join(' · ');
}

/** The oldest and the newest milestone with news, for "New in 1.1 to 1.3". */
export function newsRange(shown: NewsShown): [string, string] {
  const { milestones } = shown;
  return [milestones.at(-1)!.milestone, milestones[0]!.milestone];
}
