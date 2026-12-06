/**
 * What is new after a bigger update (decision 0020): a line at the top of the tree, once per
 * device, with the news of every milestone (minor version) since the version updated from.
 * The texts are messages per milestone (`src/lib/i18n/messages/news.ts`); patch versions
 * show nothing. The browser names the version updated from (`runtime.onInstalled`); stored
 * is only that version, until the line was shown.
 */
import type { HelpPart } from './help-links';
import { NOTHING_TO_SHOW } from './news-nothing';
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
export { NOTHING_TO_SHOW };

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
  const range = pendingRange(pending);
  const kept = range ? (pending as string) : null;
  const from = versionParts(previous);
  const to = versionParts(current);
  if (!from || !to || compareMilestones(to, from) <= 0) return kept;
  // A range the developer menu set gives way to a real update; an older version stays.
  if (range && range.until === undefined && compareMilestones(versionParts(range.from)!, from) < 0)
    return kept;
  return previous!;
}

/** Between the two versions of a range the developer menu sets: "1.0.0>1.1.0". */
const RANGE_MARK = '>';

/**
 * What is stored as waiting: the version updated from, or a range the developer menu set
 * (decision 0021), whose news end at `until` instead of the version running. Anything else
 * (older data, outside) is undefined.
 */
export function pendingRange(stored: unknown): { from: string; until?: string } | undefined {
  if (typeof stored !== 'string') return undefined;
  if (versionParts(stored)) return { from: stored };
  const [from, until, ...rest] = stored.split(RANGE_MARK);
  if (rest.length > 0 || !versionParts(from) || !versionParts(until)) return undefined;
  return { from: from!, until: until! };
}

/** The range the developer menu stores: the news after `from` up to `until`, as after an update. */
export function rangePending(from: string, until: string): string {
  return `${from}${RANGE_MARK}${until}`;
}

/**
 * Where the news of the line end. After a real update: at the version running, never past
 * it. A range the developer menu set ends where it says, also past the version running, so
 * that a milestone's news can be seen before its release (decision 0021).
 */
export function newsUntil(range: { from: string; until?: string }, version: string): string {
  return range.until ?? version;
}

/** Whether a range goes forward: `until`'s milestone after `from`'s. */
export function rangeFits(from: string, until: string): boolean {
  const a = versionParts(from);
  const b = versionParts(until);
  return a !== undefined && b !== undefined && compareMilestones(b, a) > 0;
}

/**
 * The milestone before a version's, where an update to it came from ("1.0" for 1.1.3); none
 * for the first of a major version, whose predecessor is not known here.
 */
export function milestoneBefore(version: string): string | undefined {
  const parts = versionParts(version);
  return parts && parts[1] > 0 ? `${parts[0]}.${parts[1] - 1}` : undefined;
}

/**
 * The milestones the developer menu offers for a range: every milestone of the catalog and
 * the one before each (where an update to it could come from), oldest first, each once.
 */
export function rangeChoices(catalog: NewsCatalog): string[] {
  const choices = new Map<string, [number, number, number]>();
  for (const milestone of Object.keys(catalog)) {
    const parts = versionParts(milestone);
    if (!parts) continue;
    const own = `${parts[0]}.${parts[1]}`;
    const before = milestoneBefore(own);
    if (before) choices.set(before, versionParts(before)!);
    choices.set(own, parts);
  }
  return [...choices]
    .sort(([, a], [, b]) => compareMilestones(a, b))
    .map(([milestone]) => milestone);
}

/**
 * The catalog with the developer menu's made-up milestones (decision 0021), only while its
 * "Include sample news" is on (`on` is the stored flag: anything but true is off). A real
 * milestone of the same version keeps its own news.
 */
export function withSamples(catalog: NewsCatalog, samples: NewsCatalog, on: unknown): NewsCatalog {
  if (on !== true) return catalog;
  const added = Object.entries(samples).filter(([milestone]) => !Object.hasOwn(catalog, milestone));
  return { ...Object.fromEntries(added), ...catalog };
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
