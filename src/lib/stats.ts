/**
 * The project's statistics: tests per kind, coverage, guards, code per area and project
 * numbers, for one commit (`scripts/stats.mjs`, a CI artifact on `main`) and once per release
 * in `docs/stats/history.json`, which the README's line and the website's page "Statistics"
 * show. Pure rules on what the script reads from the repository and the reports of the checks
 * that already run. A number that cannot be found, or only in part, is `null`: missing, never
 * a guess. Only counts, nothing about people.
 */
import { inScope, meetsMark, percent, type FileCoverage } from './coverage-check.ts';
import { parseGuards } from './mutate-check.ts';

/** The version of the snapshot's shape; a change that readers must know about raises it. */
export const STATS_FORMAT = 1;

/** The tests of one kind as a run reported them. */
export interface TestCount {
  /** Every test the run knows, skipped and to-do ones included. */
  total: number;
  failed: number;
  /** Skipped and to-do tests. */
  skipped: number;
}

export interface Tests {
  /** Vitest's project "unit": `src/**\/*.test.ts` and the lint rules' tests. */
  unit: TestCount | null;
  /** Vitest's project "components": `*.component.test.ts`. */
  component: TestCount | null;
  /** `tests/browser/*.test.mjs` in the test Chrome. */
  browserChrome: TestCount | null;
  /** `tests/browser/firefox.test.mjs` in the test Firefox. */
  browserFirefox: TestCount | null;
  /** `server/test/*.test.ts`. */
  server: TestCount | null;
}

/** Covered shares in percent. */
export interface Percentages {
  lines: number;
  branches: number;
}

export interface Coverage {
  extension: Percentages | null;
  server: Percentages | null;
  /** Logic files below the mark for new and changed files (90 % lines, 80 % branches). */
  filesBelowMark: number | null;
}

export interface Guards {
  /** Entries of `scripts/guards.json`. */
  total: number | null;
  /** Of those, how many the mutation spot check found caught by a test (`npm run mutate`). */
  caught: number | null;
}

/** What a file of code is for. */
export type CodeKind = 'production' | 'test' | 'tooling' | 'website';

export const CODE_KINDS: readonly CodeKind[] = ['production', 'test', 'tooling', 'website'];

export interface CodeArea {
  area: string;
  kind: CodeKind;
  files: number;
  /** Lines that are not blank. */
  lines: number;
}

export interface Code {
  areas: CodeArea[];
  totals: Record<CodeKind, { files: number; lines: number }>;
  /** Lines of test code per line of production code. */
  testRatio: number | null;
}

export interface MilestoneCount {
  title: string;
  /** Closed as completed, or about to be closed by the release (`MilestoneIssue`). */
  closedIssues: number;
}

export interface Project {
  /** Topic files in `docs/decisions/`. */
  decisions: number | null;
  /** Entries of `docs/PITFALLS.md`. */
  pitfalls: number | null;
  /** Released versions up to this one (tags `v1.2.3`, and this version). */
  releases: number | null;
  /** Issues (not pull requests) done per version milestone up to this version (`milestoneCounts`). */
  milestones: MilestoneCount[] | null;
  /** Bytes of the unpacked build. */
  build: { chrome: number | null; firefox: number | null };
}

/** The numbers of one commit. */
export interface Snapshot {
  format: number;
  version: string;
  /** The day, `YYYY-MM-DD`. */
  date: string;
  commit: string | null;
  tests: Tests;
  coverage: Coverage;
  guards: Guards;
  code: Code;
  project: Project;
}

/** `docs/stats/history.json`: one snapshot per release, oldest first. */
export interface History {
  format: number;
  releases: Snapshot[];
}

// ---------------------------------------------------------------------------------------
// Code

/** The extensions of files that count as code. */
const CODE_FILE = /\.(ts|js|mjs|cjs|svelte|astro|css)$/;

/** Whether a tracked file counts as code. */
export function isCode(path: string): boolean {
  return CODE_FILE.test(path);
}

/** Test files and test helpers: by name, or by the folder they are in. */
const TEST_FILE = [
  /\.test\.(ts|js|mjs)$/,
  /(^|\/)test-[^/]*\.ts$/,
  /^src\/(lib\/)?test\//,
  /^server\/test\//,
  /^tests\//,
];

/** What a file of code is for, by its path. */
export function codeKind(path: string): CodeKind {
  if (path.startsWith('website/')) return 'website';
  if (TEST_FILE.some((re) => re.test(path))) return 'test';
  if (path.startsWith('src/') || path.startsWith('server/src/')) return 'production';
  return 'tooling';
}

/** The areas, first match wins; a path that matches none is in "tooling". */
const AREAS: readonly (readonly [RegExp, string])[] = [
  [/^src\/lib\/tree\//, 'tree'],
  [/^src\/lib\/lists\//, 'lists'],
  [/^src\/lib\/(sync|shared)\//, 'sync'],
  [/^src\/lib\/storage\//, 'storage'],
  [/^src\/lib\/import\//, 'import'],
  [/^src\/lib\/background\//, 'background'],
  [/^src\/lib\/i18n\//, 'texts'],
  [/^src\/lib\/(settings|setting-|portable-)[^/]*$|^src\/entrypoints\/options\//, 'settings'],
  [/^src\/(lib\/ui|entrypoints)\//, 'views'],
  [/^src\/(lib\/)?test\//, 'test helpers'],
  [/^src\//, 'other'],
  [/^server\//, 'server'],
  [/^tests\/browser\//, 'browser'],
  [/^website\//, 'website'],
];

/** The area of a file of code, by its path. */
export function codeArea(path: string): string {
  return AREAS.find(([re]) => re.test(path))?.[1] ?? 'tooling';
}

/** The lines of a text that are not blank. */
export function countLines(text: string): number {
  return text.split(/\r?\n/).filter((line) => line.trim() !== '').length;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Files and lines per area and kind, the totals per kind, and test lines per production line. */
export function codeStats(files: readonly { path: string; lines: number }[]): Code {
  const byKey = new Map<string, CodeArea>();
  const totals = Object.fromEntries(
    CODE_KINDS.map((kind) => [kind, { files: 0, lines: 0 }]),
  ) as Record<CodeKind, { files: number; lines: number }>;
  for (const { path, lines } of files) {
    if (!isCode(path)) continue;
    const kind = codeKind(path);
    const area = codeArea(path);
    const key = `${kind}\n${area}`;
    const entry = byKey.get(key) ?? { area, kind, files: 0, lines: 0 };
    entry.files++;
    entry.lines += lines;
    byKey.set(key, entry);
    totals[kind].files++;
    totals[kind].lines += lines;
  }
  const areas = [...byKey.values()].sort(
    (a, b) =>
      CODE_KINDS.indexOf(a.kind) - CODE_KINDS.indexOf(b.kind) ||
      b.lines - a.lines ||
      (a.area < b.area ? -1 : 1),
  );
  const production = totals.production.lines;
  return {
    areas,
    totals,
    testRatio: production === 0 ? null : round2(totals.test.lines / production),
  };
}

// ---------------------------------------------------------------------------------------
// Tests

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const normalize = (path: string) => path.replace(/\\/g, '/');

/** Whether a reported path (absolute, any slashes) is the file of the repository `file`. */
const samePath = (reported: string, file: string) => {
  const path = normalize(reported);
  return path === file || path.endsWith(`/${file}`);
};

const emptyCount = (): TestCount => ({ total: 0, failed: 0, skipped: 0 });

function add(count: TestCount, status: 'passed' | 'failed' | 'skipped'): void {
  count.total++;
  if (status === 'failed') count.failed++;
  if (status === 'skipped') count.skipped++;
}

/** Whether a test file is one of Vitest's project "components" (as `vitest.config.ts` says). */
export const isComponentTest = (path: string) => path.endsWith('.component.test.ts');

/**
 * The tests of a Vitest JSON report (`--reporter=json`), split into its two projects. Each
 * of `testFiles` (the test files of the repository) must be in the report, or the run was
 * only a part and the counts are missing.
 */
export function vitestCounts(
  report: unknown,
  testFiles: readonly string[],
): { unit: TestCount | null; component: TestCount | null } {
  const missing = { unit: null, component: null };
  if (!isRecord(report) || !Array.isArray(report.testResults)) return missing;
  const unit = emptyCount();
  const component = emptyCount();
  const seen: string[] = [];
  for (const file of report.testResults as unknown[]) {
    if (!isRecord(file) || typeof file.name !== 'string') continue;
    const name = file.name;
    seen.push(name);
    const count = isComponentTest(normalize(name)) ? component : unit;
    const tests = Array.isArray(file.assertionResults) ? file.assertionResults : [];
    for (const test of tests as unknown[]) {
      const status = isRecord(test) ? test.status : undefined;
      add(count, status === 'passed' ? 'passed' : status === 'failed' ? 'failed' : 'skipped');
    }
  }
  const complete = testFiles.every((file) => seen.some((name) => samePath(name, file)));
  return complete ? { unit, component } : missing;
}

const XML_ENTITIES = new Map([
  ['&amp;', '&'],
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&quot;', '"'],
  ['&apos;', "'"],
]);

/**
 * The tests of a JUnit report of Node's test runner (`--test-reporter=junit`), per file as
 * the report names it. Each `<testcase>` is one test that has no subtests (a test with
 * subtests becomes a `<testsuite>`); a `<failure>` in it failed it, a `<skipped>` skipped it
 * or marked it as to do.
 */
export function junitCounts(xml: string): Map<string, TestCount> {
  const files = new Map<string, TestCount>();
  for (const match of xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const attributes = match[1] ?? '';
    const body = match[2] ?? '';
    const file = /\bfile="([^"]*)"/
      .exec(attributes)?.[1]
      ?.replace(/&(amp|lt|gt|quot|apos);/g, (entity) => XML_ENTITIES.get(entity) ?? entity);
    const key = normalize(file ?? '');
    const count = files.get(key) ?? emptyCount();
    add(count, /<failure\b/.test(body) ? 'failed' : /<skipped\b/.test(body) ? 'skipped' : 'passed');
    files.set(key, count);
  }
  return files;
}

/**
 * The sum of the counts of `files` in a JUnit report; missing when one of them has no test
 * in it (a run of only some files, or one that stopped).
 */
export function junitTotal(
  counts: ReadonlyMap<string, TestCount>,
  files: readonly string[],
): TestCount | null {
  if (files.length === 0) return null;
  const total = emptyCount();
  for (const file of files) {
    const found = [...counts].filter(([reported]) => samePath(reported, file));
    if (found.length === 0) return null;
    for (const [, count] of found) {
      total.total += count.total;
      total.failed += count.failed;
      total.skipped += count.skipped;
    }
  }
  return total;
}

/** The browser test that runs in Firefox; the others run in Chrome. */
const FIREFOX_TEST = 'tests/browser/firefox.test.mjs';

/** The browser test files, split by the browser they run in. */
export function browserTestFiles(files: readonly string[]): {
  chrome: string[];
  firefox: string[];
} {
  const tests = files.filter((file) => /^tests\/browser\/[^/]+\.test\.mjs$/.test(file));
  return {
    chrome: tests.filter((file) => file !== FIREFOX_TEST),
    firefox: tests.filter((file) => file === FIREFOX_TEST),
  };
}

// ---------------------------------------------------------------------------------------
// Coverage

/** Lines and branches covered over all files of a report. */
export function coverageTotals(files: ReadonlyMap<string, FileCoverage>): Percentages | null {
  if (files.size === 0) return null;
  let lines = 0;
  let linesCovered = 0;
  let arms = 0;
  let armsCovered = 0;
  for (const file of files.values()) {
    lines += file.lineHits.size;
    linesCovered += [...file.lineHits.values()].filter((hits) => hits > 0).length;
    arms += file.arms?.total ?? 0;
    armsCovered += file.arms?.covered ?? 0;
  }
  return { lines: percent(linesCovered, lines), branches: percent(armsCovered, arms) };
}

/** The logic files the coverage rule holds for that are below its mark. */
export function filesBelowMark(files: ReadonlyMap<string, FileCoverage>): number {
  return [...files].filter(([path, file]) => inScope(path) && !meetsMark(file)).length;
}

// ---------------------------------------------------------------------------------------
// Guards

/** The number of guards in `scripts/guards.json`, missing when it cannot be read. */
export function guardTotal(text: string | undefined): number | null {
  if (text === undefined) return null;
  try {
    return parseGuards(text).length;
  } catch {
    // ignore: a list that does not parse has no number; the snapshot says missing.
    return null;
  }
}

/**
 * How many guards the report of `npm run mutate -- --report <file>` found caught: missing
 * when the report is not one, or does not cover every guard (a run with `--only`).
 */
export function caughtGuards(report: unknown, guardIds: readonly string[]): number | null {
  if (!Array.isArray(report)) return null;
  const outcomes = new Map<string, unknown>();
  for (const entry of report as unknown[]) {
    if (isRecord(entry) && typeof entry.id === 'string') outcomes.set(entry.id, entry.outcome);
  }
  if (guardIds.length === 0 || !guardIds.every((id) => outcomes.has(id))) return null;
  return guardIds.filter((id) => outcomes.get(id) === 'caught').length;
}

// ---------------------------------------------------------------------------------------
// Project

/** The topic files among the names in `docs/decisions/` (`0001-foundations.md`). */
export function decisionCount(names: readonly string[]): number {
  return names.filter((name) => /^\d{4}-[^/]+\.md$/.test(name)).length;
}

/** The entries of `docs/PITFALLS.md`: each starts a line with `- **`. */
export function pitfallCount(markdown: string): number {
  return markdown.split(/\r?\n/).filter((line) => line.startsWith('- **')).length;
}

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/** Whether a text is a version `1.2.3`. */
export const isVersion = (text: string) => VERSION.test(text);

/** Compares two versions `1.2.3` part by part as numbers. */
export function compareVersions(a: string, b: string): number {
  const pa = VERSION.exec(a)?.slice(1).map(Number) ?? [];
  const pb = VERSION.exec(b)?.slice(1).map(Number) ?? [];
  for (let i = 0; i < 3; i++) {
    const difference = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** The released versions up to `version`: the release tags `v1.2.3` and the version itself. */
export function releaseCount(tags: readonly string[], version: string): number | null {
  if (!isVersion(version)) return null;
  const versions = new Set([version]);
  for (const tag of tags) {
    const name = tag.trim().replace(/^v/, '');
    if (tag.trim().startsWith('v') && isVersion(name) && compareVersions(name, version) <= 0)
      versions.add(name);
  }
  return versions.size;
}

/** An issue of a version milestone as the snapshot needs it: whether it is done. */
export interface MilestoneIssue {
  milestone: string;
  /** The issue's number, to name the issues a release fixes outside its milestone. */
  number: number;
  /**
   * Closed as completed, or still open with the label `implemented`: on the release branch
   * an issue is closed only when its release reaches `main` (docs/RELEASING.md, "Branches").
   */
  done: boolean;
  /** Still open: one in the milestone of the version being counted ships with it. */
  open: boolean;
}

/**
 * The issues of version milestones (titled `1.2.0`) in GitHub's list of issues
 * (`/repos/…/issues?state=all`): pull requests, issues closed as not planned and malformed
 * entries are left out. Only the milestone's title and whether it is done are kept.
 */
export function milestoneIssues(pages: readonly unknown[]): MilestoneIssue[] {
  const issues: MilestoneIssue[] = [];
  for (const page of pages) {
    if (!Array.isArray(page)) continue;
    for (const entry of page as unknown[]) {
      if (!isRecord(entry) || entry.pull_request !== undefined) continue;
      const milestone = isRecord(entry.milestone) ? entry.milestone.title : undefined;
      if (typeof milestone !== 'string' || !isVersion(milestone)) continue;
      const number = typeof entry.number === 'number' ? entry.number : 0;
      if (entry.state === 'closed') {
        if (entry.state_reason !== 'not_planned') {
          issues.push({ milestone, number, done: true, open: false });
        }
      } else if (entry.state === 'open') {
        const labels = Array.isArray(entry.labels) ? (entry.labels as unknown[]) : [];
        const implemented = labels.some((label) => isRecord(label) && label.name === 'implemented');
        issues.push({ milestone, number, done: implemented, open: true });
      }
    }
  }
  return issues;
}

/**
 * Issues done per version milestone, for the milestones up to `version`, oldest first. The
 * count is the state of today, not of the day of the release: an issue is closed only after
 * its release, so a count up to that day would miss the release's own issues. For the same
 * reason every issue still open in the milestone of `version` itself counts: the statistics
 * of a release are taken on its release branch, before the merge into `main` closes its
 * issues, and what stays in a version's milestone ships with it (an issue taken out of the
 * version leaves the milestone, docs/RELEASING.md).
 */
export function milestoneCounts(
  issues: readonly MilestoneIssue[],
  version: string,
): MilestoneCount[] {
  const counts = new Map<string, number>();
  for (const issue of issues) {
    const done = issue.done || (issue.open && issue.milestone === version);
    if (!done || compareVersions(issue.milestone, version) > 0) continue;
    counts.set(issue.milestone, (counts.get(issue.milestone) ?? 0) + 1);
  }
  return [...counts]
    .sort(([a], [b]) => compareVersions(a, b))
    .map(([title, closedIssues]) => ({ title, closedIssues }));
}

/**
 * Build sizes as `scripts/stats.mjs --build-sizes` writes them (`{ chrome, firefox }` in
 * bytes); what is not a size is missing.
 */
export function parseBuildSizes(value: unknown): Project['build'] {
  const size = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null);
  return isRecord(value)
    ? { chrome: size(value.chrome), firefox: size(value.firefox) }
    : { chrome: null, firefox: null };
}

// ---------------------------------------------------------------------------------------
// History

const isNumberOrNull = (value: unknown) =>
  value === null || (typeof value === 'number' && Number.isFinite(value));

/**
 * A snapshot read back from JSON: the fields every reader relies on are checked; a wrong
 * one refuses the whole file, so that a broken history is fixed rather than shown.
 */
export function isSnapshot(value: unknown): value is Snapshot {
  if (!isRecord(value)) return false;
  if (value.format !== STATS_FORMAT) return false;
  if (typeof value.version !== 'string' || !isVersion(value.version)) return false;
  if (typeof value.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.date)) return false;
  const { tests, coverage, guards, code, project } = value;
  if (!isRecord(tests) || !isRecord(coverage) || !isRecord(guards)) return false;
  if (!isRecord(code) || !isRecord(project)) return false;
  const countOk = (count: unknown) =>
    count === null ||
    (isRecord(count) &&
      (['total', 'failed', 'skipped'] as const).every((k) => typeof count[k] === 'number'));
  const percentagesOk = (p: unknown) =>
    p === null || (isRecord(p) && typeof p.lines === 'number' && typeof p.branches === 'number');
  return (
    (['unit', 'component', 'browserChrome', 'browserFirefox', 'server'] as const).every((k) =>
      countOk(tests[k]),
    ) &&
    percentagesOk(coverage.extension) &&
    percentagesOk(coverage.server) &&
    isNumberOrNull(coverage.filesBelowMark) &&
    isNumberOrNull(guards.total) &&
    isNumberOrNull(guards.caught) &&
    Array.isArray(code.areas) &&
    isRecord(code.totals) &&
    isNumberOrNull(code.testRatio) &&
    isNumberOrNull(project.decisions) &&
    isNumberOrNull(project.pitfalls) &&
    isNumberOrNull(project.releases) &&
    (project.milestones === null || Array.isArray(project.milestones)) &&
    isRecord(project.build)
  );
}

/** Reads `docs/stats/history.json`; throws when it is not a history. */
export function parseHistory(text: string): History {
  const raw: unknown = JSON.parse(text);
  if (!isRecord(raw) || raw.format !== STATS_FORMAT || !Array.isArray(raw.releases))
    throw new Error(`not a statistics history of format ${STATS_FORMAT}`);
  raw.releases.forEach((entry: unknown, index) => {
    if (!isSnapshot(entry)) throw new Error(`release entry ${index + 1} is not a snapshot`);
  });
  return { format: STATS_FORMAT, releases: raw.releases as Snapshot[] };
}

/** The history with the snapshot as its version's one entry, oldest version first. */
export function withRelease(history: History, snapshot: Snapshot): History {
  const releases = history.releases.filter((entry) => entry.version !== snapshot.version);
  releases.push(snapshot);
  releases.sort((a, b) => compareVersions(a.version, b.version));
  return { format: STATS_FORMAT, releases };
}

// ---------------------------------------------------------------------------------------
// What the README and the website show

/** The kinds of tests the README and the website name: Chrome and Firefox as "browser". */
export type TestKind = 'unit' | 'component' | 'browser' | 'server';

/** Browser tests in Chrome and Firefox together, or null when either was not measured. */
export function browserTotal(tests: Tests): number | null {
  const { browserChrome, browserFirefox } = tests;
  return browserChrome === null || browserFirefox === null
    ? null
    : browserChrome.total + browserFirefox.total;
}

/** The tests per kind the README and the website name, null where not measured. */
export function testKinds(tests: Tests): [TestKind, number | null][] {
  return [
    ['unit', tests.unit?.total ?? null],
    ['component', tests.component?.total ?? null],
    ['browser', browserTotal(tests)],
    ['server', tests.server?.total ?? null],
  ];
}

/**
 * The tests that were measured, summed, and the kinds that were not; null when none was. A
 * sum without a kind is shown with the kind it leaves out, never as all tests.
 */
export function testSum(tests: Tests): { sum: number; missing: TestKind[] } | null {
  const kinds = testKinds(tests);
  const known = kinds.filter(([, count]) => count !== null);
  if (known.length === 0) return null;
  return {
    sum: known.reduce((sum, [, count]) => sum + (count ?? 0), 0),
    missing: kinds.filter(([, count]) => count === null).map(([kind]) => kind),
  };
}

/** A share in percent as the README and the website show it: cut to one decimal. */
export const shownPercent = (value: number) => Math.floor(value * 10) / 10;

/**
 * Issues done in the milestone of a release's minor version (`1.1.0` for `1.1.2`); null
 * when they were not counted or that milestone is not among them: not measured is never 0.
 */
export function releaseIssues(snapshot: Snapshot): number | null {
  const title = snapshot.version.replace(/\.\d+$/, '.0');
  return snapshot.project.milestones?.find((m) => m.title === title)?.closedIssues ?? null;
}

/** Whether a number the website shows was not measured for a release. */
export function hasMissing(snapshot: Snapshot): boolean {
  const { tests, coverage, guards, code, project } = snapshot;
  return [
    ...Object.values(tests),
    coverage.extension,
    coverage.server,
    coverage.filesBelowMark,
    guards.total,
    guards.caught,
    code.testRatio,
    project.decisions,
    project.pitfalls,
    project.releases,
    project.milestones,
    project.build.chrome,
    project.build.firefox,
  ].some((value) => value === null);
}

/** A round upper end for an axis that holds `max`: 1, 2 or 5 times a power of ten. */
export function axisMax(max: number): number {
  if (!(max > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 5]) if (step * power >= max) return step * power;
  return 10 * power;
}

/** A release as the website's page shows it: the snapshot and what is worked out from it. */
export interface WebsiteRelease extends Snapshot {
  shown: {
    tests: { sum: number; missing: TestKind[] } | null;
    browser: number | null;
    coverage: { lines: number | null; branches: number | null; serverLines: number | null };
    issues: number | null;
    anyMissing: boolean;
  };
}

/** What `npm run texts` writes for the website's page "Statistics". */
export interface WebsiteStats {
  format: number;
  releases: WebsiteRelease[];
  /** The tops of the axes of the charts over all releases. */
  axes: { tests: number; code: number };
}

/** The history as the website's page shows it, with everything worked out here and tested. */
export function websiteStats(history: History): WebsiteStats {
  const releases = history.releases.map((snapshot) => {
    const percentOf = (value: number | undefined) =>
      value === undefined ? null : shownPercent(value);
    return {
      ...snapshot,
      shown: {
        tests: testSum(snapshot.tests),
        browser: browserTotal(snapshot.tests),
        coverage: {
          lines: percentOf(snapshot.coverage.extension?.lines),
          branches: percentOf(snapshot.coverage.extension?.branches),
          serverLines: percentOf(snapshot.coverage.server?.lines),
        },
        issues: releaseIssues(snapshot),
        anyMissing: hasMissing(snapshot),
      },
    };
  });
  return {
    format: STATS_FORMAT,
    releases,
    axes: {
      tests: axisMax(Math.max(0, ...releases.map((r) => r.shown.tests?.sum ?? 0))),
      code: axisMax(
        Math.max(
          0,
          ...releases.flatMap((r) => [r.code.totals.production.lines, r.code.totals.test.lines]),
        ),
      ),
    },
  };
}

// ---------------------------------------------------------------------------------------
// README

const START = '<!-- stats:start -->';
const END = '<!-- stats:end -->';

/** Where the statistics page is. */
export const STATS_PAGE = 'https://tab-bat.com/en/stats/';

const number = (value: number) => value.toLocaleString('en-US');

/** The README's line of key numbers for a release. */
export function readmeLine(snapshot: Snapshot): string {
  const { coverage, guards, code } = snapshot;
  const parts: string[] = [];
  const total = testSum(snapshot.tests);
  if (total !== null) {
    const list = testKinds(snapshot.tests)
      .flatMap(([kind, count]) => (count === null ? [] : [`${number(count)} ${kind}`]))
      .join(', ');
    const without =
      total.missing.length > 0 ? `; ${total.missing.join(' and ')} tests not measured` : '';
    parts.push(`${number(total.sum)} tests (${list}${without})`);
  }
  if (coverage.extension !== null)
    parts.push(
      `${shownPercent(coverage.extension.lines)} % of lines and ${shownPercent(coverage.extension.branches)} % of branches covered`,
    );
  if (guards.total !== null && guards.caught !== null)
    parts.push(`${guards.caught} of ${guards.total} guards caught`);
  if (code.testRatio !== null)
    parts.push(`${code.testRatio.toFixed(2)} lines of tests per line of the program`);
  const numbers = parts.length > 0 ? `${parts.join(' · ')}. ` : '';
  return `**${snapshot.version} in numbers:** ${numbers}[More statistics](${STATS_PAGE})`;
}

/**
 * The README with the text between its statistics markers replaced by `line`, after a blank
 * line as Prettier writes it.
 */
export function withReadmeLine(readme: string, line: string): string {
  const start = readme.indexOf(START);
  const end = readme.indexOf(END);
  if (start < 0 || end < start) throw new Error(`the README has no ${START} … ${END}`);
  return `${readme.slice(0, start + START.length)}\n\n${line}\n${readme.slice(end)}`;
}

/**
 * The issues a release's commits close ("Fixes #12", "Closes #12") that are not in the
 * version's milestone: they would be missing from its count. In order, each once.
 */
export function fixedOutsideMilestone(
  messages: string,
  issues: readonly MilestoneIssue[],
  version: string,
): number[] {
  const inMilestone = new Set(
    issues.filter((issue) => issue.milestone === version).map((issue) => issue.number),
  );
  const fixed = [...messages.matchAll(/\b(?:fix(?:es|ed)?|close[sd]?|resolve[sd]?) #(\d+)/gi)].map(
    (match) => Number(match[1]),
  );
  return [...new Set(fixed)].filter((number) => !inMilestone.has(number));
}
