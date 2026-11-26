import { describe, expect, it } from 'vitest';
import { addedLines, hasName, pitfallProblems, testPaths, testRefs } from './pitfalls-check';

describe('testPaths', () => {
  it('reads the files named at the end of a line', () => {
    expect(testPaths('- **A.** Text. (test: `src/lib/a.test.ts`)')).toEqual(['src/lib/a.test.ts']);
    expect(
      testPaths('- **A.** Text. (test: `src/lib/a.test.ts`, "a name"; `tests/browser/b.test.mjs`)'),
    ).toEqual(['src/lib/a.test.ts', 'tests/browser/b.test.mjs']);
  });

  it('leaves out what is no path, and says nothing without a marker', () => {
    expect(testPaths('- **A.** (test: `it works`)')).toEqual([]);
    expect(testPaths('- **A.** Text without a marker.')).toBeUndefined();
    expect(testPaths('- **A.** (test: `src/a.test.ts`) and more')).toBeUndefined();
  });
});

describe('addedLines', () => {
  it('takes the lines of every hunk, also a single one', () => {
    const diff = [
      'diff --git a/x b/x',
      '@@ -3,0 +4,2 @@ context',
      '+one',
      '+two',
      '@@ -10 +12 @@',
      '-old',
      '+new',
      '@@ -20,2 +21,0 @@',
      '-gone',
    ].join('\n');
    expect([...addedLines(diff)]).toEqual([4, 5, 12]);
  });

  it('is empty for no change', () => {
    expect(addedLines('')).toEqual(new Set());
  });
});

describe('testRefs', () => {
  it('gives each file the names that follow it, up to the next file', () => {
    expect(
      testRefs(
        '- **A.** (test: `src/a.test.ts`, "one" and "two"; `tests/b.test.mjs`, whole file; `src/c.ts`)',
      ),
    ).toEqual([
      { path: 'src/a.test.ts', names: ['one', 'two'], wholeFile: false },
      { path: 'tests/b.test.mjs', names: [], wholeFile: true },
      { path: 'src/c.ts', names: [], wholeFile: false },
    ]);
  });

  it('does not take the words inside a name as the mark of a whole file', () => {
    expect(testRefs('- **A.** (test: `src/a.test.ts`, "reads the whole file")')).toEqual([
      { path: 'src/a.test.ts', names: ['reads the whole file'], wholeFile: false },
    ]);
  });
});

describe('hasName', () => {
  it('finds a name as written, and one written with its quotes escaped', () => {
    expect(hasName("it('a name', () => {})", 'a name')).toBe(true);
    expect(hasName("it('a list\\'s name', () => {})", "a list's name")).toBe(true);
    expect(hasName("it('another name', () => {})", 'a name')).toBe(false);
  });
});

describe('pitfallProblems', () => {
  const files: Record<string, string> = {
    'src/a.test.ts': "it('holds it', () => {});\nit('a list\\'s name', () => {});",
    'ci.yml': '- run: npm run knip',
  };
  const read = (path: string) => files[path];
  const old = '- **Old.** Without a test.';
  const good = '- **Good.** (test: `src/a.test.ts`, "holds it")';

  it('accepts old lines without a test, and lines with a test that is there', () => {
    expect(pitfallProblems(['# Pitfalls', '', old, good], new Set(), read)).toEqual([]);
    expect(
      pitfallProblems(
        ['- **B.** (test: `src/a.test.ts`, "holds it" and "a list\'s name"; `ci.yml`)'],
        new Set([1]),
        read,
      ),
    ).toEqual([]);
  });

  it('asks a new or changed line for a test', () => {
    expect(pitfallProblems([old, good], new Set([1, 2]), read)).toEqual([
      'line 1: new or changed, but no "(test: path)"',
    ]);
  });

  it('does not ask text that is no list item', () => {
    expect(pitfallProblems(['Some text.', '## Section'], new Set([1, 2]), read)).toEqual([]);
  });

  it('names a test file that is not there, or no file, or a marker not at the end', () => {
    const lines = [
      '- **A.** (test: `src/gone.test.ts`, "holds it")',
      '- **B.** (test: `a name`)',
      '- **C.** (test: `src/a.test.ts`, "holds it") more text',
    ];
    expect(pitfallProblems(lines, new Set(), read)).toEqual([
      'line 1: test file not found: src/gone.test.ts',
      'line 2: "(test: …)" names no file',
      'line 3: "(test: …)" must end the line',
    ]);
  });

  it('names a test that is not in its file: renamed or removed', () => {
    const lines = [
      '- **A.** (test: `src/a.test.ts`, "held it once")',
      '- **B.** (test: `src/a.test.ts`, "holds it"; `ci.yml`, "npm run lint")',
    ];
    expect(pitfallProblems(lines, new Set(), read)).toEqual([
      'line 1: no "held it once" in src/a.test.ts',
      'line 2: no "npm run lint" in ci.yml',
    ]);
  });

  it('asks a test file for the name of a test, unless the whole file is meant', () => {
    const lines = [
      '- **A.** (test: `src/a.test.ts`)',
      '- **B.** (test: `src/a.test.ts`, whole file)',
      '- **C.** (test: `ci.yml`)',
    ];
    expect(pitfallProblems(lines, new Set(), read)).toEqual([
      'line 1: src/a.test.ts without the name of a test ("name" after the path, or "whole file")',
    ]);
  });

  it('reads each file once', () => {
    let reads = 0;
    const counted = (path: string) => {
      reads++;
      return files[path];
    };
    pitfallProblems([good, good, good], new Set(), counted);
    expect(reads).toBe(1);
  });
});
