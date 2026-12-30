import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import {
  ALONE_MARK,
  expectedSeconds,
  groupFiles,
  measuresTime,
  mergeJunit,
  reportName,
  runsAlone,
  shardFiles,
  shardFrom,
  SLOW_FILES,
  wholeReport,
  withoutNetworkSandbox,
} from './browser-tests';

describe('withoutNetworkSandbox', () => {
  it("keeps a test's own features in the one switch Chrome takes", () => {
    expect(withoutNetworkSandbox(['--a', '--disable-features=X,Y', '--b'], 'win32')).toEqual([
      '--a',
      '--b',
      '--disable-features=NetworkServiceSandbox,X,Y',
    ]);
    expect(withoutNetworkSandbox([], 'win32')).toEqual([
      '--disable-features=NetworkServiceSandbox',
    ]);
  });

  it('changes nothing where the test Chrome keeps its sandbox', () => {
    expect(withoutNetworkSandbox(['--disable-features=X'], 'linux')).toEqual([
      '--disable-features=X',
    ]);
  });
});

describe('runsAlone and measuresTime', () => {
  it('runs alone only with the mark on a line of its own', () => {
    expect(runsAlone(`import x;\n${ALONE_MARK}\r\ntest();`)).toBe(true);
    expect(runsAlone(`  ${ALONE_MARK}  `)).toBe(true);
    expect(runsAlone(`const s = '${ALONE_MARK}';`)).toBe(false);
    expect(runsAlone('test();')).toBe(false);
  });

  it('finds a budget that holds off CI only', () => {
    expect(measuresTime('if (!process.env.CI) assert.ok(took <= 10000);')).toBe(true);
    expect(measuresTime('if (! process.env.CI) {')).toBe(true);
    expect(measuresTime("...(process.env.CI ? ['--no-sandbox'] : [])")).toBe(false);
  });
});

describe('groupFiles', () => {
  const files = [
    { path: 'a.test.mjs', source: 'test();' },
    { path: 'b.test.mjs', source: `${ALONE_MARK}\ntest();` },
    { path: 'c.test.mjs', source: 'test();' },
  ];

  it('puts the files side by side first, those that run alone after, one at a time', () => {
    expect(groupFiles(files, 4)).toEqual([
      { name: 'together', files: ['a.test.mjs', 'c.test.mjs'], concurrency: 4 },
      { name: 'alone', files: ['b.test.mjs'], concurrency: 1 },
    ]);
  });

  it('leaves out a group without files', () => {
    expect(groupFiles([files[0]!], 2)).toEqual([
      { name: 'together', files: ['a.test.mjs'], concurrency: 2 },
    ]);
    expect(groupFiles([files[1]!], 2)).toEqual([
      { name: 'alone', files: ['b.test.mjs'], concurrency: 1 },
    ]);
    expect(groupFiles([], 2)).toEqual([]);
  });
});

describe('shardFrom', () => {
  it('reads the part, and is undefined without the option', () => {
    expect(shardFrom(['--no-build', '--shard', '2/3'])).toEqual({ index: 2, total: 3 });
    expect(shardFrom(['--no-build', 'a.test.mjs'])).toBeUndefined();
  });

  it('throws for a wrong value instead of running every file', () => {
    for (const value of ['0/2', '3/2', '1/0', '1', '1/2/3', '-1/2', '1.5/2', 'a/b', '', ' 1/2']) {
      expect(() => shardFrom(['--shard', value]), value).toThrow('--shard needs');
    }
    expect(() => shardFrom(['--shard'])).toThrow('--shard needs');
    expect(() => shardFrom(['--shard=1/2'])).toThrow('--shard needs');
    expect(() => shardFrom(['--shards', '1/2'])).toThrow('--shard needs');
    expect(() => shardFrom(['--shard', '1/2', '--shard', '2/2'])).toThrow('--shard needs');
  });
});

describe('shardFiles', () => {
  const all = (files: string[], total: number) =>
    Array.from({ length: total }, (_, i) => shardFiles(files, { index: i + 1, total }));

  it('puts the slow files into different parts, whatever the order they come in', () => {
    const files = ['a.test.mjs', 'sync.test.mjs', 'tests/browser/get-titles.test.mjs'];
    const parts = [['sync.test.mjs'], ['a.test.mjs', 'tests/browser/get-titles.test.mjs']];
    expect(all(files, 2)).toEqual(parts);
    expect(all([...files].reverse(), 2)).toEqual(parts);
  });

  it('leaves a part empty when there are more parts than files', () => {
    expect(all(['a.test.mjs'], 2)).toEqual([['a.test.mjs'], []]);
  });
});

describe('wholeReport', () => {
  const part = (index: number, total: number) => reportName({ index, total });

  it('takes the report of a whole run, else every part of one split', () => {
    expect(wholeReport(['vitest.json', reportName(), part(1, 2)])).toEqual(['browser-tests.xml']);
    expect(wholeReport([part(2, 2), 'checks', part(1, 2)])).toEqual([part(1, 2), part(2, 2)]);
  });

  it('is undefined with a part missing, or parts of different splits', () => {
    expect(wholeReport([])).toBeUndefined();
    expect(wholeReport([part(1, 2)])).toBeUndefined();
    expect(wholeReport([part(2, 2)])).toBeUndefined();
    expect(wholeReport([part(1, 2), part(2, 2), part(1, 3)])).toBeUndefined();
    // What a run that was stopped leaves of its two groups is no report.
    expect(wholeReport(['browser-tests.part-1-of-1.alone.xml'])).toBeUndefined();
  });
});

describe('mergeJunit', () => {
  const head = '<?xml version="1.0" encoding="utf-8"?>\n';
  const a = `${head}<testsuites>\n\t<testcase name="a" file="a.mjs"/>\n</testsuites>\n`;
  const b = `${head}<testsuites name="node" tests="1">\n\t<testcase name="b" file="b.mjs"><failure/></testcase>\n</testsuites>`;

  it('puts the test cases of every part under one root, also from a root with attributes', () => {
    const merged = mergeJunit([a, b]);
    expect(merged.match(/<testsuites\b/g)).toHaveLength(1);
    expect(merged).toContain('<testcase name="a" file="a.mjs"/>');
    expect(merged).toContain('<testcase name="b" file="b.mjs"><failure/></testcase>');
    expect(merged.startsWith(head)).toBe(true);
  });

  it('adds nothing for an empty part or one without a root', () => {
    expect(mergeJunit([a, '', 'not a report'])).toBe(mergeJunit([a]));
    expect(mergeJunit([])).toBe(`${head}<testsuites></testsuites>\n`);
  });
});

describe('the browser tests of the repository', () => {
  // A budget measured next to three other files measures their load: a file with one runs
  // alone. Without this, a new budget test would quietly run side by side.
  it('each file that checks a duration against a budget runs alone', () => {
    const files = readdirSync('tests/browser').filter((name) => name.endsWith('.test.mjs'));
    expect(files.length).toBeGreaterThan(10);
    const notAlone = files.filter((name) => {
      const source = readFileSync(`tests/browser/${name}`, 'utf8');
      return measuresTime(source) && !runsAlone(source);
    });
    expect(notAlone).toEqual([]);
    const alone = files.filter((name) => runsAlone(readFileSync(`tests/browser/${name}`, 'utf8')));
    expect(alone.length).toBeGreaterThan(0);
  });

  const names = readdirSync('tests/browser').filter((name) => name.endsWith('.test.mjs'));

  it('are each in exactly one part, for any number of parts', () => {
    for (let total = 1; total <= names.length + 1; total++) {
      const parts = Array.from({ length: total }, (_, i) =>
        shardFiles(names, { index: i + 1, total }),
      );
      expect(parts.flat().sort(), `${total} parts`).toEqual([...names].sort());
    }
  });

  it('take about the same time in the two parts of CI', () => {
    const [one, two] = [1, 2].map((index) =>
      shardFiles(names, { index, total: 2 }).reduce((sum, name) => sum + expectedSeconds(name), 0),
    );
    expect(Math.abs(one! - two!)).toBeLessThan(60);
  });

  it('has every file of the table of slow ones: a renamed file takes its time along', () => {
    expect([...SLOW_FILES.keys()].filter((name) => !names.includes(name))).toEqual([]);
  });
});
