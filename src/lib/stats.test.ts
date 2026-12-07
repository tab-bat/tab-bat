import { describe, expect, it } from 'vitest';
import { fromIstanbul, fromLcov } from './coverage-check';
import {
  axisMax,
  browserTestFiles,
  caughtGuards,
  codeArea,
  codeKind,
  codeStats,
  compareVersions,
  countLines,
  coverageTotals,
  decisionCount,
  filesBelowMark,
  guardTotal,
  hasMissing,
  isSnapshot,
  junitCounts,
  junitTotal,
  fixedOutsideMilestone,
  milestoneCounts,
  milestoneIssues,
  parseBuildSizes,
  parseHistory,
  pitfallCount,
  readmeLine,
  releaseIssues,
  releaseCount,
  STATS_FORMAT,
  testSum,
  vitestCounts,
  websiteStats,
  withReadmeLine,
  withRelease,
  type Snapshot,
} from './stats';

/** A snapshot with every number missing, and what `changes` sets. */
function snapshot(version: string, changes: Partial<Snapshot> = {}): Snapshot {
  return {
    format: STATS_FORMAT,
    version,
    date: '2026-12-04',
    commit: null,
    tests: { unit: null, component: null, browserChrome: null, browserFirefox: null, server: null },
    coverage: { extension: null, server: null, filesBelowMark: null },
    guards: { total: null, caught: null },
    code: {
      areas: [],
      totals: {
        production: { files: 0, lines: 0 },
        test: { files: 0, lines: 0 },
        tooling: { files: 0, lines: 0 },
        website: { files: 0, lines: 0 },
      },
      testRatio: null,
    },
    project: {
      decisions: null,
      pitfalls: null,
      releases: null,
      milestones: null,
      build: { chrome: null, firefox: null },
    },
    ...changes,
  };
}

describe('code', () => {
  it('sorts files into production, test, tooling and website code', () => {
    expect(codeKind('src/lib/tree/move.ts')).toBe('production');
    expect(codeKind('src/entrypoints/tree/App.svelte')).toBe('production');
    expect(codeKind('server/src/store.ts')).toBe('production');
    expect(codeKind('src/lib/tree/move.test.ts')).toBe('test');
    expect(codeKind('src/entrypoints/tree/Row.component.test.ts')).toBe('test');
    expect(codeKind('src/lib/tree/test-tree.ts')).toBe('test');
    expect(codeKind('src/lib/test/nothing-lost.ts')).toBe('test');
    expect(codeKind('src/test/setup.ts')).toBe('test');
    expect(codeKind('server/test/wait.ts')).toBe('test');
    expect(codeKind('tests/browser/lib.mjs')).toBe('test');
    expect(codeKind('eslint-rules/rules.test.js')).toBe('test');
    expect(codeKind('eslint-rules/index.js')).toBe('tooling');
    expect(codeKind('scripts/stats.mjs')).toBe('tooling');
    expect(codeKind('vitest.config.ts')).toBe('tooling');
    expect(codeKind('server/eslint.config.js')).toBe('tooling');
    expect(codeKind('website/src/pages/en/index.astro')).toBe('website');
    expect(codeKind('website/scripts/texts.mjs')).toBe('website');
  });

  it('puts each file into one area, the first that matches', () => {
    expect(codeArea('src/lib/tree/move.ts')).toBe('tree');
    expect(codeArea('src/lib/shared/crdt.ts')).toBe('sync');
    expect(codeArea('src/lib/sync/engine.ts')).toBe('sync');
    expect(codeArea('src/lib/settings.ts')).toBe('settings');
    expect(codeArea('src/lib/setting-defaults.ts')).toBe('settings');
    expect(codeArea('src/lib/portable-values.ts')).toBe('settings');
    expect(codeArea('src/entrypoints/options/App.svelte')).toBe('settings');
    expect(codeArea('src/entrypoints/tree/App.svelte')).toBe('views');
    expect(codeArea('src/lib/ui/ask.svelte.ts')).toBe('views');
    expect(codeArea('src/lib/i18n/messages/help.ts')).toBe('texts');
    expect(codeArea('src/lib/test/large.ts')).toBe('test helpers');
    expect(codeArea('src/lib/guards.ts')).toBe('other');
    expect(codeArea('server/src/store.ts')).toBe('server');
    expect(codeArea('server/test/store.test.ts')).toBe('server');
    expect(codeArea('tests/browser/sync.test.mjs')).toBe('browser');
    expect(codeArea('website/src/components/HomePage.astro')).toBe('website');
    expect(codeArea('scripts/stats.mjs')).toBe('tooling');
  });

  it('counts the lines that are not blank', () => {
    expect(countLines('a\n\n  \r\nb\r\n')).toBe(2);
    expect(countLines('')).toBe(0);
  });

  it('sums files and lines per area and kind, and the test lines per production line', () => {
    const code = codeStats([
      { path: 'src/lib/tree/move.ts', lines: 100 },
      { path: 'src/lib/tree/sync.ts', lines: 50 },
      { path: 'src/lib/tree/move.test.ts', lines: 200 },
      { path: 'server/src/store.ts', lines: 50 },
      { path: 'scripts/stats.mjs', lines: 30 },
      { path: 'website/src/pages/en/index.astro', lines: 10 },
      { path: 'README.md', lines: 999 },
      { path: 'assets/icon.svg', lines: 999 },
    ]);
    expect(code.areas).toEqual([
      { area: 'tree', kind: 'production', files: 2, lines: 150 },
      { area: 'server', kind: 'production', files: 1, lines: 50 },
      { area: 'tree', kind: 'test', files: 1, lines: 200 },
      { area: 'tooling', kind: 'tooling', files: 1, lines: 30 },
      { area: 'website', kind: 'website', files: 1, lines: 10 },
    ]);
    expect(code.totals.production).toEqual({ files: 3, lines: 200 });
    expect(code.totals.test).toEqual({ files: 1, lines: 200 });
    expect(code.testRatio).toBe(1);
    expect(codeStats([]).testRatio).toBeNull();
  });
});

describe('tests', () => {
  const report = {
    testResults: [
      {
        name: 'C:\\repo\\src\\lib\\a.test.ts',
        assertionResults: [
          { status: 'passed' },
          { status: 'failed' },
          { status: 'skipped' },
          { status: 'todo' },
        ],
      },
      {
        name: '/repo/src/entrypoints/tree/Row.component.test.ts',
        assertionResults: [{ status: 'passed' }],
      },
      { name: '/repo/src/lib/broken.test.ts' },
      'not a file',
    ],
  };
  const files = [
    'src/lib/a.test.ts',
    'src/entrypoints/tree/Row.component.test.ts',
    'src/lib/broken.test.ts',
  ];

  it('counts Vitest’s tests per project, with failed and skipped ones', () => {
    expect(vitestCounts(report, files)).toEqual({
      unit: { total: 4, failed: 1, skipped: 2 },
      component: { total: 1, failed: 0, skipped: 0 },
    });
  });

  it('has no counts from a run of only some files, or from what is no report', () => {
    const missing = { unit: null, component: null };
    expect(vitestCounts(report, [...files, 'src/lib/other.test.ts'])).toEqual(missing);
    // A file of the same name in another folder is not the file.
    expect(vitestCounts(report, ['lib/x/a.test.ts'])).toEqual(missing);
    expect(vitestCounts(null, files)).toEqual(missing);
    expect(vitestCounts({ testResults: 'x' }, files)).toEqual(missing);
  });

  // As Node's test runner writes it: a test with subtests is a suite, its subtests the cases.
  const junit = `<?xml version="1.0" encoding="utf-8"?>
<testsuites>
	<testsuite name="top" tests="2">
		<testcase name="sub1" classname="top" file="C:\\repo\\tests\\browser\\undo.test.mjs"/>
		<testcase name="sub2" classname="top" file="C:\\repo\\tests\\browser\\undo.test.mjs">
			<failure type="testCodeFailure" message="boom">x &lt; y</failure>
		</testcase>
	</testsuite>
	<testcase name="leaf" classname="test" file="/repo/tests/browser/firefox.test.mjs"/>
	<testcase name="todo" classname="test" file="/repo/tests/browser/firefox.test.mjs">
		<skipped type="todo" message="true"/>
	</testcase>
	<testcase name="odd" classname="test" file="/repo/tests/browser/a&amp;b.test.mjs"/>
</testsuites>`;

  it('counts the cases of a JUnit report per file', () => {
    const counts = junitCounts(junit);
    expect(counts.get('C:/repo/tests/browser/undo.test.mjs')).toEqual({
      total: 2,
      failed: 1,
      skipped: 0,
    });
    expect(counts.get('/repo/tests/browser/firefox.test.mjs')).toEqual({
      total: 2,
      failed: 0,
      skipped: 1,
    });
    expect(counts.has('/repo/tests/browser/a&b.test.mjs')).toBe(true);
  });

  it('sums the files asked for, and has no sum when one of them did not run', () => {
    const counts = junitCounts(junit);
    expect(junitTotal(counts, ['tests/browser/undo.test.mjs'])).toEqual({
      total: 2,
      failed: 1,
      skipped: 0,
    });
    expect(
      junitTotal(counts, ['tests/browser/undo.test.mjs', 'tests/browser/firefox.test.mjs'])?.total,
    ).toBe(4);
    expect(
      junitTotal(counts, ['tests/browser/undo.test.mjs', 'tests/browser/sync.test.mjs']),
    ).toBeNull();
    expect(junitTotal(counts, [])).toBeNull();
    expect(junitTotal(junitCounts(''), ['tests/browser/undo.test.mjs'])).toBeNull();
  });

  it('splits the browser test files by browser, without their helpers', () => {
    expect(
      browserTestFiles([
        'tests/browser/undo.test.mjs',
        'tests/browser/firefox.test.mjs',
        'tests/browser/lib.mjs',
        'src/lib/a.test.ts',
      ]),
    ).toEqual({
      chrome: ['tests/browser/undo.test.mjs'],
      firefox: ['tests/browser/firefox.test.mjs'],
    });
  });
});

describe('coverage', () => {
  const report = {
    a: {
      path: '/repo/src/lib/a.ts',
      statementMap: { 0: { start: { line: 1 } }, 1: { start: { line: 2 } } },
      s: { 0: 1, 1: 1 },
      b: { 0: [1, 1] },
    },
    b: {
      path: '/repo/src/lib/b.ts',
      statementMap: { 0: { start: { line: 1 } }, 1: { start: { line: 2 } } },
      s: { 0: 1, 1: 0 },
      b: { 0: [1, 0] },
    },
    test: {
      path: '/repo/src/lib/test/large.ts',
      statementMap: { 0: { start: { line: 1 } } },
      s: { 0: 0 },
      b: {},
    },
  };

  it('sums lines and branch arms over all files', () => {
    expect(coverageTotals(fromIstanbul(report, '/repo'))).toEqual({ lines: 60, branches: 75 });
    const server = fromLcov(
      'SF:src/a.ts\nDA:1,1\nDA:2,0\nBRDA:1,0,0,1\nend_of_record\n',
      'server/',
    );
    expect(coverageTotals(server)).toEqual({ lines: 50, branches: 100 });
    expect(coverageTotals(new Map())).toBeNull();
  });

  it('counts the logic files below the mark, not the helpers', () => {
    expect(filesBelowMark(fromIstanbul(report, '/repo'))).toBe(1);
  });
});

describe('guards', () => {
  const guards = JSON.stringify([
    { id: 'a', what: 'w', file: 'f.ts', pattern: 'x', mutation: '', tests: ['f.test.ts'] },
    { id: 'b', what: 'w', file: 'f.ts', pattern: 'y', mutation: '', tests: ['f.test.ts'] },
  ]);

  it('counts the guards, and has no number for a list that does not parse', () => {
    expect(guardTotal(guards)).toBe(2);
    expect(guardTotal('{')).toBeNull();
    expect(guardTotal(undefined)).toBeNull();
  });

  it('counts the caught guards of a report that covers every guard', () => {
    const report = [
      { id: 'a', outcome: 'caught' },
      { id: 'b', outcome: 'survived' },
    ];
    expect(caughtGuards(report, ['a', 'b'])).toBe(1);
    expect(caughtGuards([report[0]], ['a', 'b'])).toBeNull();
    expect(caughtGuards({}, ['a'])).toBeNull();
    expect(caughtGuards([], [])).toBeNull();
  });
});

describe('project', () => {
  it('counts the topic files of the decisions and the entries of the pitfalls', () => {
    expect(decisionCount(['0001-foundations.md', '0022-website.md', 'README.md'])).toBe(2);
    expect(pitfallCount('# Pitfalls\n\n## Data\n\n- **One.** x\n- **Two.** y\n- not one\n')).toBe(
      2,
    );
  });

  it('compares versions as numbers', () => {
    expect(compareVersions('1.10.0', '1.9.2')).toBeGreaterThan(0);
    expect(compareVersions('1.1.0', '1.1.0')).toBe(0);
    expect(compareVersions('0.48.26', '1.0.0')).toBeLessThan(0);
  });

  it('counts the released versions up to this one, the version itself included', () => {
    const tags = ['v1.0.0', 'v1.1.0', 'archive-before-github', 'v1.2.0', 'v1.x.0'];
    expect(releaseCount(tags, '1.1.0')).toBe(2);
    expect(releaseCount(tags, '1.0.0')).toBe(1);
    // A release made before its tag exists.
    expect(releaseCount(['v1.0.0', 'v1.1.0'], '1.2.0')).toBe(3);
    expect(releaseCount(tags, 'next')).toBeNull();
  });

  it('keeps the issues of version milestones from GitHub’s list, and whether they are done', () => {
    const pages = [
      [
        {
          number: 1,
          state: 'closed',
          state_reason: 'completed',
          milestone: { title: '1.1.0' },
          title: 'x',
        },
        { state: 'closed', state_reason: 'not_planned', milestone: { title: '1.1.0' } },
        {
          number: 3,
          state: 'open',
          milestone: { title: '1.2.0' },
          labels: [{ name: 'implemented' }],
        },
        {
          number: 4,
          state: 'open',
          milestone: { title: '1.2.0' },
          labels: [{ name: 'bug' }, 'odd'],
        },
        { state: 'open', milestone: { title: '1.2.0' } },
        { state: 'closed', pull_request: {}, milestone: { title: '1.1.0' } },
        { state: 'closed', milestone: { title: 'Review findings' } },
        { state: 'closed', milestone: null },
        { state: 'unknown', milestone: { title: '1.1.0' } },
        'junk',
      ],
      'not a page',
    ];
    expect(milestoneIssues(pages)).toEqual([
      { milestone: '1.1.0', number: 1, done: true, open: false },
      { milestone: '1.2.0', number: 3, done: true, open: true },
      { milestone: '1.2.0', number: 4, done: false, open: true },
      { milestone: '1.2.0', number: 0, done: false, open: true },
    ]);
  });

  it('counts the issues done per milestone up to a version', () => {
    const issue = (milestone: string, done: boolean, open = !done) => ({
      milestone,
      number: 0,
      done,
      open,
    });
    const issues = [
      issue('1.10.0', true),
      issue('1.1.0', true),
      issue('1.1.0', true),
      issue('1.1.0', false),
      issue('1.11.0', true),
    ];
    expect(milestoneCounts(issues, '1.10.0')).toEqual([
      { title: '1.1.0', closedIssues: 2 },
      { title: '1.10.0', closedIssues: 1 },
    ]);
    expect(milestoneCounts(issues, '1.0.0')).toEqual([]);
  });

  // The statistics of a release are taken on its release branch: its issues close only with
  // the merge into main, and an earlier count missed every one not marked as implemented.
  it('counts the issues still open in the milestone of the version itself', () => {
    const issues = [
      { milestone: '1.2.0', number: 1, done: true, open: false },
      { milestone: '1.2.0', number: 2, done: false, open: true },
      { milestone: '1.2.0', number: 3, done: false, open: true },
      { milestone: '1.1.0', number: 4, done: false, open: true },
      { milestone: '1.3.0', number: 5, done: false, open: true },
    ];
    expect(milestoneCounts(issues, '1.2.0')).toEqual([{ title: '1.2.0', closedIssues: 3 }]);
  });

  it('names the issues a release fixes outside its milestone', () => {
    const issues = [
      { milestone: '1.2.0', number: 12, done: false, open: true },
      { milestone: '1.1.0', number: 30, done: true, open: false },
    ];
    const messages = [
      'Fixes #12',
      'fixes #31',
      'Closes #30, Part of #40',
      'Resolved #31',
      'Fixed #7',
      'prefixes #8',
    ].join('\n');
    expect(fixedOutsideMilestone(messages, issues, '1.2.0')).toEqual([31, 30, 7]);
  });
});

describe('history', () => {
  it('keeps one entry per version, oldest first', () => {
    let history = { format: STATS_FORMAT, releases: [] as Snapshot[] };
    history = withRelease(history, snapshot('1.1.0'));
    history = withRelease(history, snapshot('1.0.0'));
    history = withRelease(history, snapshot('1.1.0', { date: '2026-12-05' }));
    expect(history.releases.map((entry) => [entry.version, entry.date])).toEqual([
      ['1.0.0', '2026-12-04'],
      ['1.1.0', '2026-12-05'],
    ]);
  });

  it('reads a history back and refuses one with a wrong entry', () => {
    const text = JSON.stringify({ format: STATS_FORMAT, releases: [snapshot('1.0.0')] });
    expect(parseHistory(text).releases).toHaveLength(1);
    expect(() => parseHistory('{"format":2,"releases":[]}')).toThrow('not a statistics history');
    const wrong = JSON.stringify({
      format: STATS_FORMAT,
      releases: [{ ...snapshot('1.0.0'), version: 'next' }],
    });
    expect(() => parseHistory(wrong)).toThrow('release entry 1');
  });

  it('checks every part of a snapshot', () => {
    expect(isSnapshot(snapshot('1.0.0'))).toBe(true);
    const base = snapshot('1.0.0');
    const broken: unknown[] = [
      null,
      { ...base, format: 2 },
      { ...base, date: '4.12.2026' },
      { ...base, tests: { ...base.tests, unit: { total: 'many' } } },
      { ...base, coverage: { ...base.coverage, extension: { lines: 1 } } },
      { ...base, guards: { total: '3', caught: null } },
      { ...base, code: { ...base.code, areas: {} } },
      { ...base, project: { ...base.project, milestones: 'x' } },
      { ...base, project: { ...base.project, build: null } },
    ];
    for (const value of broken) expect(isSnapshot(value), JSON.stringify(value)).toBe(false);
  });
});

describe('README', () => {
  const full = snapshot('1.1.0', {
    tests: {
      unit: { total: 4000, failed: 0, skipped: 2 },
      component: { total: 300, failed: 0, skipped: 0 },
      browserChrome: { total: 60, failed: 0, skipped: 0 },
      browserFirefox: { total: 1, failed: 0, skipped: 0 },
      server: { total: 150, failed: 0, skipped: 0 },
    },
    coverage: { extension: { lines: 93.57, branches: 85.9 }, server: null, filesBelowMark: 3 },
    guards: { total: 89, caught: 89 },
  });

  it('says the key numbers of a release in one line', () => {
    const line = readmeLine({ ...full, code: { ...full.code, testRatio: 1.2 } });
    expect(line).toBe(
      '**1.1.0 in numbers:** 4,511 tests (4,000 unit, 300 component, 61 browser, 150 server) · ' +
        '93.5 % of lines and 85.9 % of branches covered · 89 of 89 guards caught · ' +
        '1.20 lines of tests per line of the program. [More statistics](https://tab-bat.com/en/stats/)',
    );
  });

  it('names the kinds of tests not measured, and leaves out the other numbers missing', () => {
    const line = readmeLine({
      ...full,
      tests: { ...full.tests, browserFirefox: null, server: null },
      guards: { total: 89, caught: null },
    });
    expect(line).toContain(
      '4,300 tests (4,000 unit, 300 component; browser and server tests not measured)',
    );
    expect(line).not.toContain('guards');
    expect(readmeLine(snapshot('1.0.0'))).toBe(
      '**1.0.0 in numbers:** [More statistics](https://tab-bat.com/en/stats/)',
    );
  });

  it('replaces the text between the markers, as Prettier writes it', () => {
    const readme = 'a\n<!-- stats:start -->\nold\n<!-- stats:end -->\nb\n';
    expect(withReadmeLine(readme, 'new')).toBe(
      'a\n<!-- stats:start -->\n\nnew\n<!-- stats:end -->\nb\n',
    );
    expect(() => withReadmeLine('no markers', 'new')).toThrow('stats:start');
  });
});

describe('what the website shows', () => {
  const measured = snapshot('1.1.2', {
    tests: {
      unit: { total: 10, failed: 0, skipped: 0 },
      component: { total: 5, failed: 0, skipped: 0 },
      browserChrome: { total: 3, failed: 0, skipped: 0 },
      browserFirefox: null,
      server: null,
    },
    coverage: { extension: { lines: 94.99, branches: 88.93 }, server: null, filesBelowMark: 1 },
  });

  it('sums the tests measured and names the kinds that were not', () => {
    expect(testSum(measured.tests)).toEqual({ sum: 15, missing: ['browser', 'server'] });
    expect(testSum(snapshot('1.0.0').tests)).toBeNull();
  });

  it('takes the issues of the release’s milestone, missing when they were not counted', () => {
    const withMilestones = (milestones: { title: string; closedIssues: number }[] | null) => ({
      ...measured,
      project: { ...measured.project, milestones },
    });
    expect(releaseIssues(withMilestones([{ title: '1.1.0', closedIssues: 44 }]))).toBe(44);
    expect(releaseIssues(withMilestones([{ title: '1.0.0', closedIssues: 12 }]))).toBeNull();
    expect(releaseIssues(withMilestones(null))).toBeNull();
  });

  it('says whether a number of a release was not measured', () => {
    expect(hasMissing(measured)).toBe(true);
    const complete = snapshot('1.0.0', {
      tests: {
        unit: { total: 1, failed: 0, skipped: 0 },
        component: { total: 1, failed: 0, skipped: 0 },
        browserChrome: { total: 1, failed: 0, skipped: 0 },
        browserFirefox: { total: 1, failed: 0, skipped: 0 },
        server: { total: 1, failed: 0, skipped: 0 },
      },
      coverage: {
        extension: { lines: 1, branches: 1 },
        server: { lines: 1, branches: 1 },
        filesBelowMark: 0,
      },
      guards: { total: 1, caught: 1 },
      project: {
        decisions: 1,
        pitfalls: 1,
        releases: 1,
        milestones: [],
        build: { chrome: 1, firefox: 1 },
      },
    });
    expect(hasMissing({ ...complete, code: { ...complete.code, testRatio: 1 } })).toBe(false);
  });

  it('rounds the top of an axis up to 1, 2 or 5 times a power of ten', () => {
    expect(axisMax(3759)).toBe(5000);
    expect(axisMax(1500)).toBe(2000);
    expect(axisMax(100)).toBe(100);
    expect(axisMax(6100)).toBe(10000);
    expect(axisMax(0)).toBe(1);
  });

  it('works out what the page shows, with the percentages cut as in the README', () => {
    const stats = websiteStats({ format: STATS_FORMAT, releases: [measured] });
    expect(stats.releases[0]?.shown).toEqual({
      tests: { sum: 15, missing: ['browser', 'server'] },
      browser: null,
      coverage: { lines: 94.9, branches: 88.9, serverLines: null },
      issues: null,
      anyMissing: true,
    });
    expect(stats.axes).toEqual({ tests: 20, code: 1 });
    expect(readmeLine(measured)).toContain('94.9 % of lines and 88.9 % of branches');
  });

  it('reads the build sizes CI measured, missing what is not a size', () => {
    expect(parseBuildSizes({ chrome: 1679803, firefox: 1680419 })).toEqual({
      chrome: 1679803,
      firefox: 1680419,
    });
    expect(parseBuildSizes({ chrome: -1, firefox: '2' })).toEqual({ chrome: null, firefox: null });
    expect(parseBuildSizes(null)).toEqual({ chrome: null, firefox: null });
  });
});
