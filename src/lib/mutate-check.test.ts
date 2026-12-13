import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  applyMutation,
  guardsTouchedBy,
  sharedByGuards,
  outcomeOf,
  parseGuards,
  parseRunReport,
  passedFiles,
  summarize,
  type Guard,
} from './mutate-check';

const guard: Guard = {
  id: 'g',
  what: 'w',
  file: 'a.ts',
  pattern: 'if (ok) keep();',
  mutation: '',
  tests: ['a.test.ts'],
};

describe('applyMutation', () => {
  it('replaces the one place the pattern is', () => {
    const result = applyMutation('x\n  if (ok) keep();\ny', guard);
    expect(result).toEqual({ ok: true, source: 'x\n  \ny' });
  });

  it('refuses a pattern that is not there, or more than once', () => {
    expect(applyMutation('nothing', guard)).toEqual({ ok: false, problem: 'not-found' });
    expect(applyMutation('if (ok) keep(); if (ok) keep();', guard)).toEqual({
      ok: false,
      problem: 'ambiguous',
    });
  });

  it('takes the replacement as text', () => {
    const result = applyMutation('a b', { ...guard, pattern: 'a', mutation: '$& $1' });
    expect(result).toEqual({ ok: true, source: '$& $1 b' });
  });

  it('finds a regular expression, once', () => {
    const regex = { ...guard, pattern: 'n >= \\d+', regex: true, mutation: 'false' };
    expect(applyMutation('if (n >= 10) {}', regex)).toEqual({ ok: true, source: 'if (false) {}' });
    expect(applyMutation('n >= 1; n >= 2', regex)).toEqual({ ok: false, problem: 'ambiguous' });
  });

  it('says when the mutation changes nothing', () => {
    const same = { ...guard, pattern: 'a', mutation: 'a' };
    expect(applyMutation('a', same)).toEqual({ ok: false, problem: 'unchanged' });
  });
});

describe('parseGuards', () => {
  const entry = {
    id: 'one',
    what: 'w',
    file: 'a.ts',
    pattern: 'p',
    mutation: 'm',
    tests: ['a.test.ts'],
  };

  it('reads a list', () => {
    expect(parseGuards(JSON.stringify([entry, { ...entry, id: 'two', regex: true }]))).toEqual([
      entry,
      { ...entry, id: 'two', regex: true },
    ]);
  });

  it.each([
    ['not JSON', '{', /not valid JSON/],
    ['not a list', '{}', /must be a list/],
    ['an entry that is no object', '[1]', /not an object/],
    ['a missing field', JSON.stringify([{ ...entry, file: undefined }]), /"file" must be text/],
    ['an empty id', JSON.stringify([{ ...entry, id: '' }]), /empty or used twice/],
    ['an id twice', JSON.stringify([entry, entry]), /empty or used twice/],
    ['an empty pattern', JSON.stringify([{ ...entry, pattern: '' }]), /pattern is empty/],
    ['a mutation that is the pattern', JSON.stringify([{ ...entry, mutation: 'p' }]), /nothing/],
    ['no tests', JSON.stringify([{ ...entry, tests: [] }]), /list of test files/],
    ['tests that are no text', JSON.stringify([{ ...entry, tests: [1] }]), /list of test files/],
    ['a regex flag of the wrong kind', JSON.stringify([{ ...entry, regex: 1 }]), /"regex"/],
    [
      'a bad regular expression',
      JSON.stringify([{ ...entry, regex: true, pattern: '(' }]),
      /not a regular expression/,
    ],
  ])('refuses %s', (_name, text, message) => {
    expect(() => parseGuards(text)).toThrow(message);
  });
});

describe('outcomeOf and summarize', () => {
  const failed = (...failures: string[]) => ({ failures, brokenFiles: 0 });

  it('a passing run means the mutation survived', () => {
    expect(outcomeOf(0, failed())).toEqual({ outcome: 'survived' });
    expect(outcomeOf(0, undefined)).toEqual({ outcome: 'survived' });
  });

  it('a test that failed a check caught it', () => {
    expect(outcomeOf(1, failed('AssertionError: expected 1 to be 2'))).toEqual({
      outcome: 'caught',
    });
    expect(
      outcomeOf(1, failed('Error: Test timed out in 5000ms.', 'TypeError: x is not a function')),
    ).toEqual({ outcome: 'caught' });
  });

  it('a run that only timed out, broke or wrote no report says nothing about the guard', () => {
    expect(outcomeOf(1, failed('Error: Test timed out in 30000ms.'))).toEqual({
      outcome: 'broken',
      detail: 'tests only timed out, none failed a check',
    });
    expect(outcomeOf(1, failed('Hook timed out in 10000ms.')).outcome).toBe('broken');
    expect(outcomeOf(1, { failures: [], brokenFiles: 1 })).toEqual({
      outcome: 'broken',
      detail: 'a test file could not be run, no test failed',
    });
    expect(outcomeOf(1, failed())).toEqual({
      outcome: 'broken',
      detail: 'the run failed, but no test did',
    });
    expect(outcomeOf(null, undefined)).toEqual({
      outcome: 'broken',
      detail: 'the test run ended without a report',
    });
  });

  it('reads the failed tests and the files that did not run from the report of Vitest', () => {
    const report = {
      testResults: [
        {
          status: 'failed',
          assertionResults: [
            { status: 'passed', failureMessages: [] },
            { status: 'failed', failureMessages: ['AssertionError: a', 'second'] },
            { status: 'failed', failureMessages: [] },
            { status: 'failed' },
          ],
        },
        { status: 'failed', message: 'Cannot find module', assertionResults: [] },
        { status: 'failed' },
        { status: 'passed', assertionResults: [{ status: 'passed' }] },
      ],
    };
    expect(parseRunReport(JSON.stringify(report))).toEqual({
      failures: ['AssertionError: a', '', ''],
      brokenFiles: 2,
    });
    expect(parseRunReport('')).toBeUndefined();
    expect(parseRunReport('null')).toBeUndefined();
    expect(parseRunReport('{"testResults": 1}')).toBeUndefined();
  });

  it('passes only when every guard was caught', () => {
    expect(summarize([{ id: 'a', outcome: 'caught' }])).toEqual({
      lines: ['caught   a', '1 of 1 caught.'],
      failed: false,
    });
    const bad = summarize([
      { id: 'a', outcome: 'caught' },
      { id: 'b', outcome: 'survived' },
      { id: 'c', outcome: 'broken', detail: 'not-found' },
    ]);
    expect(bad.failed).toBe(true);
    expect(bad.lines).toEqual([
      'caught   a',
      'SURVIVED b',
      'BROKEN   c (not-found)',
      '1 of 3 caught, 2 not.',
    ]);
  });
});

describe('passedFiles', () => {
  it('names the files that passed, with forward slashes', () => {
    const report = JSON.stringify({
      testResults: [
        { name: 'C:\\repo\\a.test.ts', status: 'passed' },
        { name: '/repo/b.test.ts', status: 'failed' },
        { name: '/repo/c.test.ts', status: 'passed' },
        { status: 'passed' },
      ],
    });
    expect([...passedFiles(report)]).toEqual(['C:/repo/a.test.ts', '/repo/c.test.ts']);
  });

  it('names none for what is not a report', () => {
    expect(passedFiles('not json').size).toBe(0);
    expect(passedFiles('{}').size).toBe(0);
    expect(passedFiles('null').size).toBe(0);
  });
});

describe('guardsTouchedBy', () => {
  const other: Guard = {
    ...guard,
    id: 'h',
    file: 'lib/b.ts',
    tests: ['lib/b.test.ts', 'c.test.ts'],
  };

  it('keeps the guards whose file changed', () => {
    expect(guardsTouchedBy([guard, other], ['a.ts']).map((g) => g.id)).toEqual(['g']);
  });

  it('keeps the guards one of whose tests changed: a weaker test can let a guard go', () => {
    expect(guardsTouchedBy([guard, other], ['c.test.ts']).map((g) => g.id)).toEqual(['h']);
  });

  it('reads paths with backslashes as well', () => {
    expect(guardsTouchedBy([guard, other], ['lib\\b.ts']).map((g) => g.id)).toEqual(['h']);
  });

  it('keeps none when nothing of theirs changed', () => {
    expect(guardsTouchedBy([guard, other], ['README.md', 'lib/a.ts'])).toEqual([]);
  });

  it('keeps the guards with a folder of tests in which a file changed', () => {
    const folder: Guard = { ...guard, id: 'f', tests: ['src/lib/tree'] };
    expect(guardsTouchedBy([folder], ['src/lib/tree/x.test.ts']).map((g) => g.id)).toEqual(['f']);
    expect(guardsTouchedBy([folder], ['src/lib/treehouse.ts'])).toEqual([]);
  });

  it('keeps all when a shared test helper, the test setup, the packages or the check itself changed', () => {
    for (const shared of [
      'src/lib/background/test-background.ts',
      'src\\lib\\tree\\test-tree.ts',
      'src/lib/test/large.ts',
      'src/test/setup.ts',
      'vitest.config.ts',
      'package.json',
      'package-lock.json',
      'scripts/mutate.mjs',
      'src/lib/mutate-check.ts',
    ]) {
      expect(
        guardsTouchedBy([guard, other], [shared], [guard, other]).map((g) => g.id),
        shared,
      ).toEqual(['g', 'h']);
    }
  });

  it('of a changed list, keeps only the entries that are new or differ, by id', () => {
    const added: Guard = { ...guard, id: 'new', file: 'n.ts', tests: ['n.test.ts'] };
    const moved: Guard = { ...other, tests: ['lib/b.test.ts'] };
    expect(
      guardsTouchedBy([guard, moved, added], ['scripts/guards.json'], [guard, other]).map(
        (g) => g.id,
      ),
    ).toEqual(['h', 'new']);
    expect(guardsTouchedBy([guard, other], ['scripts/guards.json'], [guard, other])).toEqual([]);
  });

  it('of a changed list, still keeps the guards whose file or tests changed', () => {
    expect(
      guardsTouchedBy([guard, other], ['scripts/guards.json', 'a.ts'], [guard, other]).map(
        (g) => g.id,
      ),
    ).toEqual(['g']);
  });

  it('keeps all when the list changed and its former state is not known', () => {
    expect(guardsTouchedBy([guard, other], ['scripts/guards.json']).map((g) => g.id)).toEqual([
      'g',
      'h',
    ]);
  });

  it('a list that did not change: its former state does not count', () => {
    const changedSince: Guard = { ...guard, mutation: 'x' };
    expect(guardsTouchedBy([changedSince], ['README.md'], [guard])).toEqual([]);
  });

  it('the guards of the repository: a shared helper picks every one', () => {
    const guards = parseGuards(readFileSync('scripts/guards.json', 'utf8'));
    expect(guardsTouchedBy(guards, ['src/lib/background/test-background.ts'])).toHaveLength(
      guards.length,
    );
    expect(sharedByGuards('src/lib/background/commit.ts')).toBe(false);
    expect(sharedByGuards('src/lib/background/commit.test.ts')).toBe(false);
    expect(sharedByGuards('scripts/guards.json')).toBe(false);
  });
});

describe('the guards of the repository', () => {
  // Without this, a guard whose line was rewritten (or copied into a second place) is only
  // found by `npm run mutate` at release time; here every push finds it.
  it('each finds its line exactly once and changes it', () => {
    const guards = parseGuards(readFileSync('scripts/guards.json', 'utf8'));
    expect(guards.length).toBeGreaterThan(0);
    const problems = guards.flatMap((g) => {
      const mutated = applyMutation(readFileSync(g.file, 'utf8'), g);
      return mutated.ok ? [] : [`${g.id}: ${mutated.problem}`];
    });
    expect(problems).toEqual([]);
  });
});
