/**
 * How `scripts/test-browser.mjs` runs the browser tests: which files belong to a part of
 * them, which run side by side and which alone, and the one JUnit report made of the reports
 * of both groups. Pure rules; the script reads the files and runs Node's test runner.
 */

/** The line that keeps a browser test file from running next to others. */
export const ALONE_MARK = '// test-browser: alone';

/** Whether a browser test file asks to run alone (`ALONE_MARK` on a line of its own). */
export const runsAlone = (source: string): boolean =>
  source.split(/\r?\n/).some((line) => line.trim() === ALONE_MARK);

/**
 * Whether a browser test file checks a duration against a budget: such a check holds only
 * off CI (`!process.env.CI`), where the machine is the maintainer's and no other file runs.
 */
export const measuresTime = (source: string): boolean => /!\s*process\.env\.CI\b/.test(source);

/** A group of files and how many of them run at once. */
export interface Group {
  name: 'together' | 'alone';
  files: string[];
  concurrency: number;
}

/**
 * The files side by side (`concurrency` at once) first, then those that run alone one after
 * another; a group without files is left out. Files are kept in the order given.
 */
export function groupFiles(
  files: readonly { path: string; source: string }[],
  concurrency: number,
): Group[] {
  const alone = files.filter((f) => runsAlone(f.source)).map((f) => f.path);
  const together = files.filter((f) => !runsAlone(f.source)).map((f) => f.path);
  const groups: Group[] = [
    { name: 'together', files: together, concurrency },
    { name: 'alone', files: alone, concurrency: 1 },
  ];
  return groups.filter((g) => g.files.length > 0);
}

/** One part of the browser tests, `index` (from 1) of `total`. */
export interface Shard {
  index: number;
  total: number;
}

/**
 * The part asked for with `--shard 1/2`; undefined without the option. Throws for anything
 * else that starts with `--shard`: a mistyped part must not quietly run every file, or none.
 */
export function shardFrom(args: readonly string[]): Shard | undefined {
  const given = args.filter((arg) => arg.startsWith('--shard'));
  if (given.length === 0) return undefined;
  const value = args[args.indexOf('--shard') + 1] ?? '';
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(value);
  const shard = { index: Number(match?.[1]), total: Number(match?.[2]) };
  if (given.length > 1 || given[0] !== '--shard' || !match || shard.index > shard.total) {
    throw new Error('--shard needs one part of a number of parts, like "--shard 1/2".');
  }
  return shard;
}

/**
 * Seconds of the browser test files that take 25 or more, one after another on GitHub's
 * runner (from the times in CI's log, 2026-12-30). Only these: they decide whether the parts
 * take equally long, and a table of every file would be out of date with each new one. A
 * wrong number costs balance, never a test. Look again when the parts differ by minutes.
 */
export const SLOW_FILES: ReadonlyMap<string, number> = new Map([
  ['accessibility.test.mjs', 29],
  ['browser-start-firefox.test.mjs', 25],
  ['drag-aids.test.mjs', 30],
  ['events.test.mjs', 31],
  ['firefox-get-titles.test.mjs', 60],
  ['firefox-stays-open.test.mjs', 27],
  ['firefox-sync.test.mjs', 35],
  ['firefox-taken-out.test.mjs', 27],
  ['firefox-update-window.test.mjs', 50],
  ['firefox.test.mjs', 88],
  ['folder.test.mjs', 55],
  ['get-titles.test.mjs', 93],
  ['large.test.mjs', 35],
  ['no-answer.test.mjs', 39],
  ['one-page-reopen.test.mjs', 43],
  ['opening.test.mjs', 50],
  ['popup-move.test.mjs', 32],
  ['stays-open.test.mjs', 28],
  ['sync.test.mjs', 188],
  ['undo.test.mjs', 84],
  ['unload.test.mjs', 38],
  ['update-window.test.mjs', 65],
]);

/** Seconds of a file that is not in `SLOW_FILES`: the average of those files. */
const OTHER_FILE = 11;

/** The seconds a browser test file is expected to take on GitHub's runner. */
export const expectedSeconds = (path: string): number =>
  SLOW_FILES.get(path.slice(path.lastIndexOf('/') + 1)) ?? OTHER_FILE;

/**
 * The files of one part, sorted by name: the slowest file first, each goes to the part with
 * the least time so far (the first of equals). Every part works out the same split from the
 * same files, in whatever order they come, so each file is in exactly one part.
 */
export function shardFiles(files: readonly string[], { index, total }: Shard): string[] {
  const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const slowestFirst = [...files].sort(
    (a, b) => expectedSeconds(b) - expectedSeconds(a) || byName(a, b),
  );
  const parts = Array.from({ length: total }, () => ({ seconds: 0, files: [] as string[] }));
  for (const file of slowestFirst) {
    const least = parts.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    least.files.push(file);
    least.seconds += expectedSeconds(file);
  }
  return (parts[index - 1]?.files ?? []).sort(byName);
}

/** The report of a run; a part has its own name, so that two parts can lie side by side. */
export const reportName = (shard?: Shard): string =>
  shard ? `browser-tests.part-${shard.index}-of-${shard.total}.xml` : 'browser-tests.xml';

/**
 * The reports among the file `names` that together hold every browser test: the one of a
 * whole run, else those of all parts of one split. Undefined when a part is not there, or
 * when parts of different splits lie there (their tests would count twice).
 */
export function wholeReport(names: readonly string[]): string[] | undefined {
  if (names.includes(reportName())) return [reportName()];
  const parts = names.filter((name) => /^browser-tests\.part-\d+-of-\d+\.xml$/.test(name));
  const total = Number(/-of-(\d+)\.xml$/.exec(parts[0] ?? '')?.[1] ?? 0);
  const all = Array.from({ length: total }, (_, i) => reportName({ index: i + 1, total }));
  const complete = parts.length === total && all.every((name) => parts.includes(name));
  return total > 0 && complete ? all : undefined;
}

/**
 * One JUnit report from the reports of several runs of Node's test runner: what is inside
 * each `<testsuites>` root (with or without attributes) under one root. A part that is empty
 * or has no such root (a run that wrote nothing) adds nothing.
 */
export function mergeJunit(parts: readonly string[]): string {
  const inner = parts.map(
    (xml) => /<testsuites\b[^>]*>([\s\S]*)<\/testsuites>/.exec(xml)?.[1] ?? '',
  );
  return `<?xml version="1.0" encoding="utf-8"?>\n<testsuites>${inner.join('')}</testsuites>\n`;
}

/**
 * A test's switches with Chrome's sandbox for its network process off, on Windows only. The test
 * Chrome lies in a folder that this sandbox may not read (an installed Chrome has the rights
 * from its setup): the network process failed at every start and was started again without the
 * sandbox, and in about one start in twenty under load processes of extensions that were just
 * starting ended; without the failing sandbox none did. Chrome takes only the last `--disable-features`, so a test's own
 * features go into the same switch.
 */
export function withoutNetworkSandbox(args: string[], platform: string): string[] {
  if (platform !== 'win32') return args;
  const name = '--disable-features=';
  const own = args.filter((arg) => arg.startsWith(name)).map((arg) => arg.slice(name.length));
  return [
    ...args.filter((arg) => !arg.startsWith(name)),
    `${name}${['NetworkServiceSandbox', ...own].join(',')}`,
  ];
}
