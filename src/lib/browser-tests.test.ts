import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import {
  ALONE_MARK,
  groupFiles,
  measuresTime,
  mergeJunit,
  runsAlone,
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
});
