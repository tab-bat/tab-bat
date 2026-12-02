/**
 * What is new after a bigger update (decision 0020): a line at the top of the tree, once per
 * device, with the news of every milestone (minor version) since the version updated from.
 * The texts are messages per milestone (`src/lib/i18n/messages/news.ts`); patch versions
 * show nothing. The browser names the version updated from (`runtime.onInstalled`); stored
 * is only that version, until the line was shown.
 */
import type { HelpPart } from './help-links';
import { editValue, type StoredValue } from './settings';

/** One piece of news: a few words for the line, a sentence for the list, a part of the help. */
export interface NewsEntry {
  title: string;
  text: string;
  help?: HelpPart;
  /** Only in this browser: the feature exists only there. */
  only?: 'chrome' | 'firefox';
}

/** Said for a milestone with nothing users notice: a decision, not a forgotten entry. */
export const NOTHING_TO_SHOW = 'nothing to show';

/** A milestone's news: what users notice, or explicitly nothing. */
export type MilestoneNews = readonly NewsEntry[] | typeof NOTHING_TO_SHOW;

/** The news of each milestone, by its version without the patch ("1.1"). */
export type NewsCatalog = Readonly<Record<string, MilestoneNews>>;

/** The news of one milestone as shown: its version and what is in it for this browser. */
export interface MilestoneShown {
  milestone: string;
  entries: NewsEntry[];
}

/** A version's numbers: "1.1.0" or a milestone "1.1"; anything else is undefined. */
export function versionParts(version: unknown): [number, number, number] | undefined {
  if (typeof version !== 'string') return undefined;
  const match = /^(\d{1,6})\.(\d{1,6})(?:\.(\d{1,6}))?$/.exec(version);
  if (!match) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
}

/** The milestone a version belongs to: "1.1" for 1.1.3. */
export function milestoneOf(version: string): string | undefined {
  const parts = versionParts(version);
  return parts ? `${parts[0]}.${parts[1]}` : undefined;
}

/** Compares the milestones of two versions (the patch does not count). */
function compareMilestones(a: [number, number, number], b: [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1];
}

/**
 * What to store after an update from `previous` to `current`, given what is stored
 * (`pending`, the version of an update whose news were not shown yet). An update within a
 * milestone (a patch, or the same version again) or back to an older one changes nothing;
 * otherwise the older of the two versions is kept, so that news skipped by two updates in a
 * row are all shown. A stored value that is not a version (older data, outside) is replaced.
 */
export function pendingAfterUpdate(
  pending: unknown,
  previous: string | undefined,
  current: string,
): string | null {
  const kept = versionParts(pending) ? (pending as string) : null;
  const from = versionParts(previous);
  const to = versionParts(current);
  if (!from || !to || compareMilestones(to, from) <= 0) return kept;
  if (kept && compareMilestones(versionParts(kept)!, from) < 0) return kept;
  return previous!;
}

/**
 * The news since `previous` up to `current`, newest milestone first: each milestone after
 * the one of `previous`, up to the one of `current`, with what it has for this browser.
 * Milestones with nothing to show, or with nothing for this browser, are left out.
 */
export function newsSince(
  previous: unknown,
  current: string,
  catalog: NewsCatalog,
  browserName: 'chrome' | 'firefox',
): MilestoneShown[] {
  const from = versionParts(previous);
  const to = versionParts(current);
  if (!from || !to) return [];
  return newsWhere(
    catalog,
    browserName,
    (at) => compareMilestones(at, from) > 0 && compareMilestones(at, to) <= 0,
  );
}

/**
 * The news of every milestone, newest first, with what each has for this browser: the list
 * the help shows at any time ("Show what is new"). Milestones with nothing to show, or with
 * nothing for this browser, are left out.
 */
export function allNews(catalog: NewsCatalog, browserName: 'chrome' | 'firefox'): MilestoneShown[] {
  return newsWhere(catalog, browserName, () => true);
}

/** The milestones `within` takes, newest first, each with what it has for this browser. */
function newsWhere(
  catalog: NewsCatalog,
  browserName: 'chrome' | 'firefox',
  within: (at: [number, number, number]) => boolean,
): MilestoneShown[] {
  const shown: MilestoneShown[] = [];
  for (const [milestone, news] of Object.entries(catalog)) {
    const at = versionParts(milestone);
    if (!at || news === NOTHING_TO_SHOW || !within(at)) continue;
    const entries = news.filter((entry) => !entry.only || entry.only === browserName);
    if (entries.length > 0) shown.push({ milestone, entries });
  }
  return shown.sort((a, b) =>
    compareMilestones(versionParts(b.milestone)!, versionParts(a.milestone)!),
  );
}

/**
 * Notes an update the browser reported, in one edit of the stored value. Called from
 * `runtime.onInstalled`, which names the version updated from.
 */
export function rememberUpdate(
  item: StoredValue<string | null>,
  previous: string | undefined,
  current: string,
): Promise<string | null> {
  return editValue(item, (now) => pendingAfterUpdate(now, previous, current));
}

/**
 * After the line was shown: forgets the stored version, but only if it is still the one
 * shown from. An update noted meanwhile from an older version keeps its news for the next
 * view.
 */
export function forgetShown(
  item: StoredValue<string | null>,
  shownFrom: unknown,
): Promise<string | null> {
  return editValue(item, (now) => (now === shownFrom ? null : now));
}
