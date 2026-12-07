// The statistics of the page "Statistics": docs/stats/history.json, which `npm run texts`
// checks and works out with the extension's tested rules (src/lib/stats.ts, websiteStats),
// writing the result into src/content/stats/history.json. This file only names its shape:
// no rule lives here. A missing number is null and shows as "not measured", never as 0.
import data from '../content/stats/history.json';

export type TestKind = 'unit' | 'component' | 'browser' | 'server';

interface TestCount {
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
  coverage: { filesBelowMark: number | null };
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
    /** Issues of the release's milestone. */
    issues: number | null;
    build: { chrome: number | null; firefox: number | null };
  };
  /** Worked out by `npm run texts`. */
  shown: {
    tests: { sum: number; missing: TestKind[] } | null;
    browser: number | null;
    /** Cut to one decimal, as in the README. */
    coverage: { lines: number | null; branches: number | null; serverLines: number | null };
    anyMissing: boolean;
  };
}

const stats = data as unknown as { releases: Release[]; axes: { tests: number; code: number } };

/** Every release with statistics, oldest first. */
export const releases: Release[] = stats.releases;

/** The tops of the charts' axes. */
export const axes = stats.axes;
