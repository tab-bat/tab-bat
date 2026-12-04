// The statistics of the page "Statistics": docs/stats/history.json, which `npm run texts`
// checks (src/lib/stats.ts of the extension, parseHistory) and writes into
// src/content/stats/history.json. The shape here is the part of a snapshot this page shows;
// a missing number is null and shows as "not measured", never as 0.
import history from '../content/stats/history.json';

export interface TestCount {
  total: number;
  failed: number;
  skipped: number;
}

export interface Release {
  version: string;
  date: string;
  tests: {
    unit: TestCount | null;
    component: TestCount | null;
    browserChrome: TestCount | null;
    browserFirefox: TestCount | null;
    server: TestCount | null;
  };
  coverage: {
    extension: { lines: number; branches: number } | null;
    server: { lines: number; branches: number } | null;
    filesBelowMark: number | null;
  };
  guards: { total: number | null; caught: number | null };
  code: {
    areas: { area: string; kind: string; files: number; lines: number }[];
    totals: Record<'production' | 'test' | 'tooling' | 'website', { files: number; lines: number }>;
    testRatio: number | null;
  };
  project: {
    decisions: number | null;
    pitfalls: number | null;
    releases: number | null;
    milestones: { title: string; closedIssues: number }[] | null;
    build: { chrome: number | null; firefox: number | null };
  };
}

/** Every release with statistics, oldest first. */
export const releases: Release[] = (history as unknown as { releases: Release[] }).releases;

/** The kinds of tests the page names: browser tests in Chrome and Firefox as one. */
export type TestKind = 'unit' | 'component' | 'browser' | 'server';

/**
 * The tests of a release that were measured, summed, and the kinds that were not; null when
 * none was measured.
 */
export function testTotal(release: Release): { sum: number; missing: TestKind[] } | null {
  const kinds: [TestKind, number | null][] = [
    ['unit', release.tests.unit?.total ?? null],
    ['component', release.tests.component?.total ?? null],
    ['browser', browserTotal(release)],
    ['server', release.tests.server?.total ?? null],
  ];
  const known = kinds.filter(([, count]) => count !== null);
  if (known.length === 0) return null;
  return {
    sum: known.reduce((sum, [, count]) => sum + (count ?? 0), 0),
    missing: kinds.filter(([, count]) => count === null).map(([kind]) => kind),
  };
}

/** Browser tests in Chrome and Firefox together, or null when either was not measured. */
export function browserTotal(release: Release): number | null {
  const { browserChrome, browserFirefox } = release.tests;
  return browserChrome === null || browserFirefox === null
    ? null
    : browserChrome.total + browserFirefox.total;
}

/** Whether a number the page shows was not measured for a release. */
export function hasMissing(release: Release): boolean {
  const { tests, coverage, guards, code, project } = release;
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

/** Issues closed in the milestone of a release's minor version (1.1.0 for 1.1.2). */
export function milestoneIssues(release: Release): number | null {
  const milestone = release.version.replace(/\.\d+$/, '.0');
  if (release.project.milestones === null) return null;
  return release.project.milestones.find((m) => m.title === milestone)?.closedIssues ?? 0;
}

/** A round upper end for an axis that holds `max`: 1, 2 or 5 times a power of ten. */
export function axisMax(max: number): number {
  if (!(max > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 5, 10]) if (step * power >= max) return step * power;
  return 10 * power;
}
