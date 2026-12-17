import { describe, expect, it } from 'vitest';
import {
  baselineOfChanges,
  changedLinesCovered,
  coverageProblems,
  fromIstanbul,
  fromLcov,
  globToRegExp,
  inScope,
  nextBaseline,
  parseBaseline,
  parseDiff,
  partialRise,
  risenFiles,
  type ChangedFile,
  type FileCoverage,
} from './coverage-check';

/** A file's coverage from hits per line and per branch arm. */
function file(lineHits: Record<number, number>, branchHits: number[] = []): FileCoverage {
  const hits = new Map(Object.entries(lineHits).map(([line, n]) => [Number(line), n]));
  const covered = [...hits.values()].filter((n) => n > 0).length;
  const arms = branchHits.filter((n) => n > 0).length;
  return {
    lines: hits.size ? Math.floor((covered / hits.size) * 10000) / 100 : 100,
    branches: branchHits.length ? Math.floor((arms / branchHits.length) * 10000) / 100 : 100,
    lineHits: hits,
  };
}

/** Ten lines, the first `covered` of them run, and branches as given. */
function lines(covered: number, branchHits: number[] = []): FileCoverage {
  const hits: Record<number, number> = {};
  for (let line = 1; line <= 10; line++) hits[line] = line <= covered ? 1 : 0;
  return file(hits, branchHits);
}

const changed = (lineNumbers: number[], added = false): ChangedFile => ({
  added,
  lines: lineNumbers,
});

describe('globToRegExp and inScope', () => {
  it('reads * within a folder and ** across folders', () => {
    expect(globToRegExp('src/*.ts').test('src/a.ts')).toBe(true);
    expect(globToRegExp('src/*.ts').test('src/x/a.ts')).toBe(false);
    expect(globToRegExp('src/**/*.ts').test('src/a.ts')).toBe(true);
    expect(globToRegExp('src/**/*.ts').test('src/x/y/a.ts')).toBe(true);
    expect(globToRegExp('src/x/**').test('src/x/y/a.ts')).toBe(true);
    expect(globToRegExp('a.b').test('axb')).toBe(false);
  });

  it('holds for logic files, not for tests, helpers, wiring and texts', () => {
    expect(inScope('src/lib/tree/move.ts')).toBe(true);
    expect(inScope('src/lib/settings.ts')).toBe(true);
    expect(inScope('src/entrypoints/tree/keyboard.ts')).toBe(true);
    expect(inScope('src/entrypoints/tree/tree-client.svelte.ts')).toBe(true);
    expect(inScope('server/src/store.ts')).toBe(true);
    expect(inScope('src/lib/tree/move.test.ts')).toBe(false);
    expect(inScope('src/lib/tree/test-tree.ts')).toBe(false);
    expect(inScope('src/lib/background/tracker.ts')).toBe(false);
    expect(inScope('src/entrypoints/tree/main.ts')).toBe(false);
    expect(inScope('src/entrypoints/background.ts')).toBe(false);
    expect(inScope('src/lib/i18n/messages/de.ts')).toBe(false);
    expect(inScope('src/entrypoints/tree/App.svelte')).toBe(false);
    expect(inScope('scripts/check-coverage.mjs')).toBe(false);
    expect(inScope('server/test/server.test.ts')).toBe(false);
  });
});

describe('fromIstanbul', () => {
  it('counts a line once with its highest statement count, and every branch arm', () => {
    const report = {
      'C:\\repo\\src\\lib\\a.ts': {
        path: 'C:\\repo\\src\\lib\\a.ts',
        statementMap: {
          0: { start: { line: 1 } },
          1: { start: { line: 1 } },
          2: { start: { line: 2 } },
          3: { start: { line: 3 } },
        },
        s: { 0: 0, 1: 2, 2: 0, 3: 1 },
        b: { 0: [1, 0], 1: [3, 2] },
      },
    };
    const a = fromIstanbul(report, 'C:/repo').get('src/lib/a.ts');
    expect(a?.lines).toBe(66.66);
    expect(a?.branches).toBe(75);
    expect(a?.lineHits).toEqual(
      new Map([
        [1, 2],
        [2, 0],
        [3, 1],
      ]),
    );
  });

  it('keeps the line each branch arm starts on, with the highest count there', () => {
    const report = {
      a: {
        path: '/repo/src/lib/a.ts',
        statementMap: { 0: { start: { line: 1 } } },
        s: { 0: 1 },
        branchMap: {
          0: { locations: [{ start: { line: 1 } }, { start: { line: 2 } }] },
          1: { locations: [{ start: { line: 2 } }, {}] },
        },
        b: { 0: [1, 0], 1: [4, 0] },
      },
    };
    const a = fromIstanbul(report, '/repo').get('src/lib/a.ts');
    expect(a?.branches).toBe(50);
    expect(a?.armHits).toEqual(
      new Map([
        [1, 1],
        [2, 4],
        [0, 0],
      ]),
    );
  });

  it('takes a file without lines or branches as covered and skips what is not a file', () => {
    const report = { x: { path: '/repo/src/lib/empty.ts' }, y: null, z: { path: 3 } };
    const files = fromIstanbul(report, '/repo/');
    expect([...files.keys()]).toEqual(['src/lib/empty.ts']);
    expect(files.get('src/lib/empty.ts')).toMatchObject({ lines: 100, branches: 100 });
    expect(fromIstanbul(null, '/repo').size).toBe(0);
  });

  it('keeps a path outside the root as it is', () => {
    const report = { x: { path: '/elsewhere/a.ts', statementMap: {}, s: {}, b: {} } };
    expect([...fromIstanbul(report, '/repo').keys()]).toEqual(['/elsewhere/a.ts']);
  });
});

describe('fromLcov', () => {
  it('reads lines and branches per file, with the prefix and forward slashes', () => {
    const text = [
      'TN:',
      'SF:src\\store.ts',
      'DA:1,1',
      'DA:2,0',
      'BRDA:1,0,0,1',
      'BRDA:1,0,1,-',
      'end_of_record',
      'SF:src/env.ts',
      'DA:1,4',
      'end_of_record',
    ].join('\r\n');
    const files = fromLcov(text, 'server/');
    expect(files.get('server/src/store.ts')).toMatchObject({ lines: 50, branches: 50 });
    expect(files.get('server/src/env.ts')).toMatchObject({ lines: 100, branches: 100 });
    expect(files.get('server/src/store.ts')?.armHits).toEqual(new Map([[1, 1]]));
  });

  it('ignores records without a file and malformed lines', () => {
    const files = fromLcov('DA:1,1\nend_of_record\nSF:a.ts\nDA:x,1\nBRDA:1,0\n', '');
    expect(files.size).toBe(0);
    const closed = fromLcov('SF:a.ts\nDA:x,1\nBRDA:1,0\nend_of_record\n', '');
    expect(closed.get('a.ts')).toMatchObject({ lines: 100, branches: 0 });
  });
});

describe('parseDiff', () => {
  it('lists new and changed files with the lines on the new side, without deleted files', () => {
    const diff = [
      'diff --git a/src/lib/a.ts b/src/lib/a.ts',
      'index 1..2 100644',
      '--- a/src/lib/a.ts',
      '+++ b/src/lib/a.ts',
      '@@ -3 +3 @@ x',
      '-old',
      '+new',
      '@@ -10,0 +11,2 @@',
      '+one',
      '+two',
      '@@ -20,2 +22,0 @@',
      'diff --git a/src/lib/b.ts b/src/lib/b.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/lib/b.ts',
      '@@ -0,0 +1,3 @@',
      'diff --git a/src/lib/c.ts b/src/lib/c.ts',
      'deleted file mode 100644',
      '--- a/src/lib/c.ts',
      '+++ /dev/null',
      '@@ -1,3 +0,0 @@',
    ].join('\n');
    const files = parseDiff(diff);
    expect(files.get('src/lib/a.ts')).toEqual({ added: false, lines: [3, 11, 12] });
    expect(files.get('src/lib/b.ts')).toEqual({ added: true, lines: [1, 2, 3] });
    expect(files.has('src/lib/c.ts')).toBe(false);
  });

  it('keeps the old path of a renamed file, also without a change in it', () => {
    const diff = [
      'diff --git a/src/lib/old.ts b/src/lib/new.ts',
      'similarity index 100%',
      'rename from src/lib/old.ts',
      'rename to src/lib/new.ts',
      'diff --git a/src/lib/x.ts b/src/lib/y.ts',
      'similarity index 90%',
      'rename from src/lib/x.ts',
      'rename to src/lib/y.ts',
      '--- a/src/lib/x.ts',
      '+++ b/src/lib/y.ts',
      '@@ -1 +1 @@',
      '@@ broken',
    ].join('\n');
    const files = parseDiff(diff);
    expect(files.get('src/lib/new.ts')).toEqual({
      added: false,
      renamedFrom: 'src/lib/old.ts',
      lines: [],
    });
    expect(files.get('src/lib/y.ts')).toEqual({
      added: false,
      renamedFrom: 'src/lib/x.ts',
      lines: [1],
    });
  });

  it('marks a new file that git names before its new file line', () => {
    const diff = 'diff --git a/a.ts b/b.ts\nnew file mode 100644\n';
    expect(parseDiff(diff).get('b.ts')?.added).toBe(true);
  });
});

describe('parseBaseline', () => {
  it('keeps only well-formed entries', () => {
    expect(
      parseBaseline({
        'a.ts': { lines: 50, branches: 40 },
        'b.ts': { lines: '50', branches: 40 },
        'c.ts': null,
      }),
    ).toEqual({ 'a.ts': { lines: 50, branches: 40 } });
    expect(parseBaseline([])).toEqual({});
  });

  it('does not take an inherited name for an entry', () => {
    const baseline = parseBaseline(JSON.parse('{"__proto__": {"lines": 1, "branches": 1}}'));
    expect(
      coverageProblems(
        new Map([['src/lib/a.ts', lines(5)]]),
        new Map([['src/lib/a.ts', changed([1])]]),
        baseline,
        (file) => file === 'src/lib/a.ts',
      ),
    ).toHaveLength(1);
  });
});

describe('changedLinesCovered', () => {
  it('counts only lines that can be executed', () => {
    const coverage = file({ 1: 1, 2: 0, 5: 3 });
    expect(changedLinesCovered(coverage, [1, 2, 3, 4])).toBe(50);
    expect(changedLinesCovered(coverage, [3, 4])).toBe(100);
  });

  it('counts a line no statement starts on by the branch arms that start on it', () => {
    // `if (a &&` on line 1, `b)` on line 2: line 2 is no statement start, but an arm.
    const coverage = { ...file({ 1: 1, 3: 1 }), armHits: new Map([[2, 0]]) };
    expect(changedLinesCovered(coverage, [2])).toBe(0);
    expect(changedLinesCovered(coverage, [1, 2, 3])).toBe(66.66);
    coverage.armHits.set(2, 5);
    expect(changedLinesCovered(coverage, [2])).toBe(100);
  });
});

describe('coverageProblems', () => {
  const path = 'src/lib/a.ts';

  it('accepts a new or changed file at the mark', () => {
    const coverage = new Map([[path, lines(9, [1, 1, 1, 1, 0])]]);
    expect(coverageProblems(coverage, new Map([[path, changed([1], true)]]), {})).toEqual([]);
    expect(coverageProblems(coverage, new Map([[path, changed([1])]]), {})).toEqual([]);
  });

  it('rejects a new file below the mark, also with a baseline under its name', () => {
    const coverage = new Map([[path, lines(9, [1, 1, 1, 0, 0])]]);
    const baseline = { [path]: { lines: 10, branches: 10 } };
    const problems = coverageProblems(coverage, new Map([[path, changed([1], true)]]), baseline);
    expect(problems).toEqual([
      'src/lib/a.ts: 90 % lines, 60 % branches; a new or changed file needs 90 % and 80 %',
    ]);
  });

  it('rejects a changed file below the mark without a baseline', () => {
    const coverage = new Map([[path, lines(5)]]);
    expect(coverageProblems(coverage, new Map([[path, changed([1])]]), {})).toHaveLength(1);
  });

  it('accepts a changed file below the mark that keeps its baseline and covers its changes', () => {
    const coverage = new Map([[path, lines(5)]]);
    const baseline = { [path]: { lines: 50, branches: 100 } };
    expect(coverageProblems(coverage, new Map([[path, changed([1, 2, 3])]]), baseline)).toEqual([]);
  });

  it('rejects a changed file below the mark whose changed lines are not covered', () => {
    const coverage = new Map([[path, lines(5)]]);
    const baseline = { [path]: { lines: 50, branches: 100 } };
    expect(coverageProblems(coverage, new Map([[path, changed([4, 5, 6])]]), baseline)).toEqual([
      'src/lib/a.ts: 66.66 % of the changed lines covered; a file below the mark needs 90 %',
    ]);
  });

  it('finds the baseline of a renamed file under its old name', () => {
    const coverage = new Map([['src/lib/b.ts', lines(5)]]);
    const baseline = { [path]: { lines: 50, branches: 100 } };
    const changes = new Map([['src/lib/b.ts', { ...changed([1]), renamedFrom: path }]]);
    expect(coverageProblems(coverage, changes, baseline, (file) => file !== path)).toEqual([]);
  });

  it('rejects any file that fell below its baseline, changed or not', () => {
    const coverage = new Map([
      [path, lines(4)],
      ['src/lib/b.ts', lines(5, [1, 0])],
      ['src/lib/c.ts', lines(5)],
    ]);
    const baseline = {
      [path]: { lines: 50, branches: 100 },
      'src/lib/b.ts': { lines: 50, branches: 60 },
      'src/lib/c.ts': { lines: 50, branches: 100 },
      'src/lib/gone.ts': { lines: 50, branches: 100 },
    };
    const gone = (file: string) => file !== 'src/lib/gone.ts';
    expect(coverageProblems(coverage, new Map(), baseline, gone)).toEqual([
      'src/lib/a.ts: 40 % lines, 100 % branches, fell below the baseline (50 % lines, 100 % branches)',
      'src/lib/b.ts: 50 % lines, 50 % branches, fell below the baseline (50 % lines, 60 % branches)',
    ]);
  });

  it('names a file of the baseline that was not measured, unless the file is gone', () => {
    const coverage = new Map([[path, lines(5)]]);
    const baseline = {
      [path]: { lines: 50, branches: 100 },
      'server/src/cli.ts': { lines: 77, branches: 41 },
      'src/lib/gone.ts': { lines: 50, branches: 100 },
    };
    const exists = (file: string) => file !== 'src/lib/gone.ts';
    const notMeasured =
      'server/src/cli.ts: no coverage measured (run npm run coverage, and npm test in server/, first)';
    expect(coverageProblems(coverage, new Map(), baseline, exists)).toEqual([notMeasured]);
    // Without a look at the disk nothing counts as gone.
    expect(coverageProblems(coverage, new Map(), baseline)).toHaveLength(2);
    // A changed file is named once, not once for the change and once for the baseline.
    const changes = new Map([['server/src/cli.ts', changed([1])]]);
    expect(coverageProblems(coverage, changes, baseline, exists)).toEqual([notMeasured]);
  });

  it('lets a file lie a little under its baseline, as the platforms measure apart', () => {
    const coverage = new Map([[path, lines(5, [1, 0])]]);
    expect(
      coverageProblems(coverage, new Map(), { [path]: { lines: 50.9, branches: 50.9 } }),
    ).toEqual([]);
    expect(
      coverageProblems(coverage, new Map(), { [path]: { lines: 51.1, branches: 50 } }),
    ).toHaveLength(1);
  });

  it('ignores files out of scope and names files in scope that were not measured', () => {
    const changes = new Map([
      ['README.md', changed([1])],
      ['src/lib/a.test.ts', changed([1])],
      ['src/lib/new.ts', changed([1], true)],
    ]);
    expect(coverageProblems(new Map(), changes, {})).toEqual([
      'src/lib/new.ts: no coverage measured (run npm run coverage, and npm test in server/, first)',
    ]);
  });
});

describe('nextBaseline', () => {
  it('holds every file in scope below the mark, never lower than before, sorted', () => {
    const coverage = new Map([
      ['src/lib/z.ts', lines(5)],
      ['src/lib/a.ts', lines(6, [1, 0])],
      ['src/lib/ok.ts', lines(10)],
      ['src/lib/tree/test-tree.ts', lines(1)],
    ]);
    const old = {
      'src/lib/a.ts': { lines: 70, branches: 10 },
      'src/lib/ok.ts': { lines: 50, branches: 50 },
    };
    const next = nextBaseline(coverage, old);
    expect(next).toEqual({
      'src/lib/a.ts': { lines: 70, branches: 50 },
      'src/lib/z.ts': { lines: 50, branches: 100 },
    });
    expect(Object.keys(next)).toEqual(['src/lib/a.ts', 'src/lib/z.ts']);
  });

  it('keeps a file no report has while it is still there: the baseline never falls', () => {
    const coverage = new Map([['src/lib/z.ts', lines(5)]]);
    const old = {
      'server/src/cli.ts': { lines: 77, branches: 41 },
      'src/lib/gone.ts': { lines: 50, branches: 50 },
    };
    const exists = (file: string) => file === 'server/src/cli.ts';
    const next = nextBaseline(coverage, old, exists);
    expect(next).toEqual({
      'server/src/cli.ts': { lines: 77, branches: 41 },
      'src/lib/z.ts': { lines: 50, branches: 100 },
    });
    expect(Object.keys(next)).toEqual(['server/src/cli.ts', 'src/lib/z.ts']);
    // Without a look at the disk only what was measured is held.
    expect(Object.keys(nextBaseline(coverage, old))).toEqual(['src/lib/z.ts']);
  });
});

describe('risenFiles', () => {
  const coverage = new Map([
    ['src/lib/b.ts', lines(8)],
    ['src/lib/a.ts', lines(5, [1, 1])],
    ['src/lib/same.ts', lines(5)],
    ['src/lib/fell.ts', lines(4)],
  ]);
  const baseline = {
    'src/lib/b.ts': { lines: 60, branches: 100 },
    'src/lib/a.ts': { lines: 50, branches: 99.5 },
    'src/lib/same.ts': { lines: 50, branches: 100 },
    'src/lib/fell.ts': { lines: 50, branches: 100 },
    'src/lib/unmeasured.ts': { lines: 10, branches: 10 },
  };

  it('names the files whose lines or branches rose above the baseline, sorted', () => {
    expect(risenFiles(coverage, baseline)).toEqual(['src/lib/a.ts', 'src/lib/b.ts']);
  });

  it('with a slack, counts only a rise by more than that', () => {
    expect(risenFiles(coverage, baseline, 1)).toEqual(['src/lib/b.ts']);
    expect(risenFiles(coverage, baseline, 20)).toEqual([]);
  });

  it('names nothing without a baseline', () => {
    expect(risenFiles(coverage, {})).toEqual([]);
  });
});

describe('partialRise', () => {
  const unchanged = {
    'server/src/cli.ts': { lines: 10, branches: 10 },
    'src/lib/higher.ts': { lines: 50, branches: 100 },
    'src/lib/little.ts': { lines: 59.5, branches: 100 },
    'src/lib/reached.ts': { lines: 80, branches: 100 },
    'src/lib/not-reached.ts': { lines: 30, branches: 100 },
    'src/lib/not-measured.ts': { lines: 30, branches: 100 },
  };
  const coverage = new Map([
    // Left from an earlier run of the server's tests: nothing of it changed now.
    ['server/src/cli.ts', lines(9)],
    ['src/lib/higher.ts', lines(6)],
    ['src/lib/little.ts', lines(6)],
    ['src/lib/reached.ts', lines(5)],
    ['src/lib/not-reached.ts', lines(0)],
  ]);

  it('some tests alone above the baseline are a rise; below it, they leave it open', () => {
    expect(partialRise(coverage, unchanged)).toEqual({
      risen: ['src/lib/higher.ts'],
      open: ['src/lib/little.ts', 'src/lib/reached.ts'],
    });
  });

  it('counts branches that ran in a rise too', () => {
    const entry = { 'src/lib/a.ts': { lines: 50, branches: 50 } };
    expect(partialRise(new Map([['src/lib/a.ts', lines(4, [1, 1, 1, 0])]]), entry).risen).toEqual([
      'src/lib/a.ts',
    ]);
  });
});

describe('baselineOfChanges', () => {
  it('keeps all entries of the server once something of it changed: its tests run whole', () => {
    const baseline = {
      'server/src/cli.ts': { lines: 50, branches: 60 },
      'src/lib/a.ts': { lines: 50, branches: 60 },
    };
    const changes = new Map([['server/test/cli.test.ts', changed([1])]]);
    expect(Object.keys(baselineOfChanges(baseline, changes))).toEqual(['server/src/cli.ts']);
  });

  const baseline = {
    'src/lib/a.ts': { lines: 50, branches: 60 },
    'src/lib/old.ts': { lines: 40, branches: 40 },
    'src/lib/untouched.ts': { lines: 10, branches: 10 },
  };

  it('keeps the entries of the changed files, also under the name they were renamed from', () => {
    const changes = new Map<string, ChangedFile>([
      ['src/lib/a.ts', changed([1])],
      ['src/lib/new.ts', { added: false, renamedFrom: 'src/lib/old.ts', lines: [] }],
      ['src/lib/b.ts', changed([1], true)],
    ]);
    expect(baselineOfChanges(baseline, changes)).toEqual({
      'src/lib/a.ts': { lines: 50, branches: 60 },
      'src/lib/old.ts': { lines: 40, branches: 40 },
    });
  });

  it('a partial run: an untouched file of the baseline neither fails nor counts as risen', () => {
    // Only the tests of a.ts ran: untouched.ts was not measured, and a.ts rose.
    const coverage = new Map([['src/lib/a.ts', lines(7)]]);
    const changes = new Map([['src/lib/a.ts', changed([1])]]);
    const part = baselineOfChanges(baseline, changes);
    expect(coverageProblems(coverage, changes, part)).toEqual([]);
    expect(risenFiles(coverage, part, 1)).toEqual(['src/lib/a.ts']);
    expect(coverageProblems(coverage, changes, baseline)).toEqual([
      expect.stringContaining('src/lib/old.ts'),
      expect.stringContaining('src/lib/untouched.ts'),
    ]);
  });

  it('takes a name like __proto__ as an entry of its own', () => {
    const odd = parseBaseline(JSON.parse('{"__proto__": {"lines": 1, "branches": 2}}'));
    const kept = baselineOfChanges(odd, new Map([['__proto__', changed([1])]]));
    expect(Object.hasOwn(kept, '__proto__')).toBe(true);
  });
});
