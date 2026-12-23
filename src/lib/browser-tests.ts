/**
 * How `scripts/test-browser.mjs` runs the browser tests: which files run side by side and
 * which alone, and the one JUnit report made of the reports of both groups. Pure rules; the
 * script reads the files and runs Node's test runner.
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
