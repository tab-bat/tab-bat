import { describe, expect, it } from 'vitest';
import { addedLines, pitfallProblems, testPaths } from './pitfalls-check';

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

describe('pitfallProblems', () => {
  const there = (path: string) => path === 'src/a.test.ts';
  const old = '- **Old.** Without a test.';
  const good = '- **Good.** (test: `src/a.test.ts`)';

  it('accepts old lines without a test, and lines with a test that is there', () => {
    expect(pitfallProblems(['# Pitfalls', '', old, good], new Set(), there)).toEqual([]);
  });

  it('asks a new or changed line for a test', () => {
    expect(pitfallProblems([old, good], new Set([1, 2]), there)).toEqual([
      'line 1: new or changed, but no "(test: path)"',
    ]);
  });

  it('does not ask text that is no list item', () => {
    expect(pitfallProblems(['Some text.', '## Section'], new Set([1, 2]), there)).toEqual([]);
  });

  it('names a test file that is not there, or no file, or a marker not at the end', () => {
    const lines = [
      '- **A.** (test: `src/gone.test.ts`)',
      '- **B.** (test: `a name`)',
      '- **C.** (test: `src/a.test.ts`) more text',
    ];
    expect(pitfallProblems(lines, new Set(), there)).toEqual([
      'line 1: test file not found: src/gone.test.ts',
      'line 2: "(test: …)" names no file',
      'line 3: "(test: …)" must end the line',
    ]);
  });
});
