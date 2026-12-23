import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import {
  applyMutation,
  dependencies,
  guardsTouchedBy,
  importsOf,
  isSourceFile,
  isTestHelper,
  resolveImport,
  SETUP_FILES,
  sharedByGuards,
  testsReaching,
  outcomeOf,
  parseGuards,
  parseRunReport,
  passedFiles,
  summarize,
  type Guard,
  type SourceFile,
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

  it('a test that failed a check caught it, and the first such failure is named', () => {
    expect(outcomeOf(1, failed('AssertionError: expected 1 to be 2\n    at a.test.ts:3'))).toEqual({
      outcome: 'caught',
      detail: 'AssertionError: expected 1 to be 2',
    });
    expect(
      outcomeOf(1, failed('Error: Test timed out in 5000ms.', 'TypeError: x is not a function')),
    ).toEqual({ outcome: 'caught', detail: 'TypeError: x is not a function' });
    expect(outcomeOf(1, failed(`Error: ${'x'.repeat(300)}`)).detail).toHaveLength(160);
  });

  it('a step over its time budget says nothing about the guard: a busy machine does that too', () => {
    const budget =
      'AssertionError: moving one: took 912 ms, budget 400 ms (800 ms on this machine now: its unit takes 90 ms, 45 ms where the budgets were set): expected 912 to be less than 800';
    expect(outcomeOf(1, failed(budget))).toEqual({
      outcome: 'broken',
      detail: 'tests only timed out or went over a time budget, none failed a check',
    });
    expect(outcomeOf(1, failed('Error: Test timed out in 30000ms.', budget)).outcome).toBe(
      'broken',
    );
    expect(outcomeOf(1, failed(budget, 'AssertionError: expected 1 to be 2')).outcome).toBe(
      'caught',
    );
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

  it('keeps all when the test configuration, the packages or the check itself changed', () => {
    for (const shared of [
      'vitest.config.ts',
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      'wxt.config.ts',
      'scripts/mutate.mjs',
      'src/lib/mutate-check.ts',
    ]) {
      expect(
        guardsTouchedBy([guard, other], [shared], [guard, other], []).map((g) => g.id),
        shared,
      ).toEqual(['g', 'h']);
    }
  });

  it('keeps all when a shared test helper changed and the files are not known', () => {
    for (const shared of [
      'src/lib/background/test-background.ts',
      'src\\lib\\tree\\test-tree.ts',
      'src/lib/test/large.ts',
      'src/test/setup.ts',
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

  it('the guards of the repository: only the files of the check and the tests pick every one', () => {
    expect(sharedByGuards('src/lib/background/test-background.ts')).toBe(false);
    expect(sharedByGuards('src/test/setup.ts')).toBe(false);
    expect(sharedByGuards('src/lib/background/commit.ts')).toBe(false);
    expect(sharedByGuards('src/lib/background/commit.test.ts')).toBe(false);
    expect(sharedByGuards('scripts/guards.json')).toBe(false);
  });
});

describe('importsOf and resolveImport', () => {
  it('names the modules of imports, re-exports, import() and the mocks of Vitest', () => {
    const source = [
      "import { a } from './a';",
      'import {',
      '  b, // the second',
      '  type C,',
      "} from '../b.ts';",
      "import type { D } from '@/lib/d';",
      "import './side-effect';",
      "export { e } from './e.js';",
      "export * from '~/f';",
      "const g = await import('./g');",
      "vi.mock('./h', () => ({}));",
      "const i = await vi.importActual('@@/scripts/i.mjs');",
      "import svelte from 'svelte';",
      "export const text = 'not a module';",
      '<script lang="ts">import J from \'./J.svelte\';',
      `  const source = "import { k } from './k';";`,
    ].join('\n');
    expect(importsOf(source).sort()).toEqual(
      [
        './a',
        '../b.ts',
        '@/lib/d',
        './side-effect',
        './e.js',
        '~/f',
        './g',
        './h',
        '@@/scripts/i.mjs',
        'svelte',
        './J.svelte',
      ].sort(),
    );
  });

  it('finds the file of a module of the repository, with or without its ending', () => {
    const files = new Set([
      'src/lib/a.ts',
      'src/lib/b.svelte',
      'src/lib/c/index.ts',
      'src/lib/d.ts',
      'scripts/e.mjs',
      'src/f.json',
    ]);
    const exists = (path: string) => files.has(path);
    const from = 'src/lib/x/y.test.ts';
    expect(resolveImport(from, '../a', exists)).toBe('src/lib/a.ts');
    expect(resolveImport(from, '../a.ts', exists)).toBe('src/lib/a.ts');
    expect(resolveImport(from, '../d.js', exists)).toBe('src/lib/d.ts');
    expect(resolveImport(from, './../b.svelte', exists)).toBe('src/lib/b.svelte');
    expect(resolveImport(from, '../c', exists)).toBe('src/lib/c/index.ts');
    expect(resolveImport(from, '@/lib/a', exists)).toBe('src/lib/a.ts');
    expect(resolveImport(from, '~/lib/a?raw', exists)).toBe('src/lib/a.ts');
    expect(resolveImport(from, '@@/scripts/e.mjs', exists)).toBe('scripts/e.mjs');
    expect(resolveImport(from, '../../f.json', exists)).toBe('src/f.json');
  });

  it('leaves packages out, and says when a module of the repository has no file', () => {
    const exists = () => false;
    expect(resolveImport('src/a.ts', 'svelte', exists)).toBeNull();
    expect(resolveImport('src/a.ts', '@testing-library/svelte', exists)).toBeNull();
    expect(resolveImport('src/a.ts', 'node:fs', exists)).toBeNull();
    expect(resolveImport('src/a.ts', './gone', exists)).toBeUndefined();
    expect(resolveImport('src/a.ts', '@/gone', exists)).toBeUndefined();
  });
});

describe('a changed shared test helper', () => {
  const helper = 'src/lib/test/large.ts';
  const files: SourceFile[] = [
    { path: helper, source: "import { tree } from '../tree';" },
    { path: 'src/lib/tree.ts', source: '' },
    { path: 'src/lib/fixture.ts', source: "export * from './test/large';" },
    { path: 'src/lib/direct.test.ts', source: "import { large } from './test/large';" },
    { path: 'src/lib/through.test.ts', source: "import { fixture } from '@/lib/fixture';" },
    { path: 'src/lib/data.test.ts', source: "readFileSync('src/lib/test/large.ts');" },
    { path: 'src/lib/folder/inner.test.ts', source: "import '../test/large';" },
    { path: 'src/lib/other.test.ts', source: "import { tree } from './tree';" },
    { path: 'src/test/setup.ts', source: "import 'fake-indexeddb/auto';" },
  ];
  const at = (id: string, tests: string[], file = 'src/lib/tree.ts'): Guard => ({
    ...guard,
    id,
    file,
    tests,
  });
  const guards = [
    at('direct', ['src/lib/direct.test.ts']),
    at('through', ['src/lib/other.test.ts', 'src/lib/through.test.ts']),
    at('data', ['src/lib/data.test.ts']),
    at('folder', ['src/lib/folder/']),
    at('other', ['src/lib/other.test.ts']),
    at('emptyFolder', ['src/lib/none']),
  ];
  const picked = (changed: string[], list: readonly SourceFile[] = files) =>
    guardsTouchedBy(guards, changed, undefined, list).map((g) => g.id);

  it('keeps only the guards whose tests depend on it, also through other files', () => {
    expect(picked([helper])).toEqual(['direct', 'through', 'data', 'folder']);
  });

  it('keeps the guards whose guarded file depends on it', () => {
    const own = at('own', ['src/lib/other.test.ts'], 'src/lib/fixture.ts');
    expect(guardsTouchedBy([own], [helper], undefined, files).map((g) => g.id)).toEqual(['own']);
  });

  it('keeps all when a setup file depends on it, or is it', () => {
    const setup: SourceFile = { path: 'src/test/setup.ts', source: "import '../lib/test/large';" };
    const withSetup = [...files.filter((f) => f.path !== setup.path), setup];
    expect(picked([helper], withSetup)).toHaveLength(guards.length);
    expect(picked(['src/test/setup.ts'])).toHaveLength(guards.length);
  });

  it('keeps all when no file depends on it: it may be read in a way not seen', () => {
    const alone = files.filter((f) => !f.source.includes('large'));
    expect(picked([helper], alone)).toHaveLength(guards.length);
    expect(testsReaching(['src/lib/test/gone.ts'], files)).toBeUndefined();
  });

  it('is a helper only when it is no test and not shared by every guard', () => {
    expect(isTestHelper('src/lib/background/test-background.ts')).toBe(true);
    expect(isTestHelper('src/test/view.ts')).toBe(true);
    expect(isTestHelper('src/lib/test/large.test.ts')).toBe(false);
    expect(isTestHelper('vitest.config.ts')).toBe(false);
    expect(isTestHelper('src/lib/tree.ts')).toBe(false);
  });
});

/** The files of the repository, as `scripts/mutate.mjs` reads them. */
function repositoryFiles(): SourceFile[] {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\n')
    .filter((path) => isSourceFile(path) && existsSync(path))
    .map((path) => ({ path, source: readFileSync(path, 'utf8') }));
}

describe('the imports of the repository', () => {
  it('each module of the repository that a file imports is found', () => {
    // Files made by a build or by `wxt prepare`, and the examples of this test.
    const known = [
      'eslint.config.js ./.wxt/eslint-auto-imports.mjs',
      'website/src/content/news.ts ./news.json',
      'website/src/lib/stats.ts ../content/stats/history.json',
      'src/lib/mutate-check.test.ts ./g',
      'src/lib/mutate-check.test.ts ./h',
      'src/lib/mutate-check.test.ts @@/scripts/i.mjs',
    ];
    const unresolved = dependencies(repositoryFiles()).unresolved.map(
      ({ from, name }) => `${from} ${name}`,
    );
    expect(unresolved.filter((line) => !known.includes(line))).toEqual([]);
  });

  it('the setup files are those of vitest.config.ts', () => {
    const config = readFileSync('vitest.config.ts', 'utf8');
    const listed = /setupFiles: \[([^\]]*)\]/.exec(config)?.[1] ?? '';
    const named = [...listed.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(named.filter((name) => !name?.startsWith('virtual:'))).toEqual(SETUP_FILES);
  });

  it('a change to the test background picks the guards whose tests use it, not all', () => {
    const guards = parseGuards(readFileSync('scripts/guards.json', 'utf8'));
    const files = repositoryFiles();
    const helper = 'src/lib/background/test-background.ts';
    const picked = guardsTouchedBy(guards, [helper], undefined, files);
    const users = files
      .filter((f) => /\.test\.ts$/.test(f.path) && f.source.includes('test-background'))
      .map((f) => f.path);
    expect(users.length).toBeGreaterThan(0);
    expect(picked.length).toBeGreaterThan(0);
    expect(picked.length).toBeLessThan(guards.length);
    for (const g of guards) {
      if (g.tests.some((t) => users.includes(t))) expect(picked, g.id).toContain(g);
    }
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
