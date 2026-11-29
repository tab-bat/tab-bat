/**
 * No source file holds a raw control character other than tab and line breaks. One byte such
 * as NUL makes git, grep and GitHub take the whole file for binary: its changes show no diff
 * and searches skip it. Write it as an escape (`\0`, `\u0000`) instead.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The places of raw control characters in a text (all but tab, line feed and carriage return). */
function rawControls(text: string): { line: number; code: number }[] {
  const found: { line: number; code: number }[] = [];
  let line = 1;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (char === '\n') line++;
    else if ((code < 0x20 && code !== 0x09 && code !== 0x0d) || code === 0x7f) {
      found.push({ line, code });
    }
  }
  return found;
}

const TEXT_FILES = /\.(ts|js|mjs|cjs|svelte|css|html|json|md|yml|yaml)$/;

describe('raw control characters in source files', () => {
  it('finds them, with their line', () => {
    expect(rawControls('a\tb\r\nc')).toEqual([]);
    expect(rawControls("a\n'\u0000x'\n\u001b")).toEqual([
      { line: 2, code: 0 },
      { line: 3, code: 27 },
    ]);
    expect(rawControls('\u007f')).toEqual([{ line: 1, code: 127 }]);
  });

  it('are in no file of the repository', () => {
    const files = execFileSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      {
        encoding: 'utf8',
      },
    )
      .split('\0')
      .filter((file) => TEXT_FILES.test(file));
    expect(files.length).toBeGreaterThan(100);
    const bad = files.flatMap((file) => {
      let text: string;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        // Listed but gone from disk (deleted, not yet committed): nothing to check.
        return [];
      }
      return rawControls(text).map(({ line, code }) => `${file}:${line} (code ${code})`);
    });
    expect(bad).toEqual([]);
  });
});
