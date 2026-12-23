/**
 * The mutation spot check (`scripts/mutate.mjs`, list in `scripts/guards.json`): a guard is a
 * line of code whose removal or flip some test must notice. Each entry names the line, what
 * to put in its place and the tests that must then fail. Pure rules; the script runs git and
 * the tests.
 */

/** One guard to try. */
export interface Guard {
  /** Short name, unique in the list. */
  id: string;
  /** What the guard holds, in a few words. */
  what: string;
  /** The file, relative to the repository root. */
  file: string;
  /** The text of the line (a part of it), or a regular expression with `regex`. Unique in the file. */
  pattern: string;
  regex?: boolean;
  /** What takes its place; the empty string removes it. */
  mutation: string;
  /** The test files to run with the mutation applied; at least one must fail. */
  tests: string[];
}

const isString = (value: unknown): value is string => typeof value === 'string';

/** Reads and checks the list of guards; one wrong entry names itself and refuses the list. */
export function parseGuards(text: string): Guard[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('guards.json is not valid JSON');
  }
  if (!Array.isArray(raw)) throw new Error('guards.json must be a list');
  const seen = new Set<string>();
  return raw.map((entry: unknown, index) => {
    const at = `guard ${index + 1}`;
    if (typeof entry !== 'object' || entry === null) throw new Error(`${at} is not an object`);
    const e = entry as Record<string, unknown>;
    for (const key of ['id', 'what', 'file', 'pattern', 'mutation'] as const) {
      if (!isString(e[key])) throw new Error(`${at}: "${key}" must be text`);
    }
    const id = e.id as string;
    if (id === '' || seen.has(id)) throw new Error(`${at}: id "${id}" is empty or used twice`);
    seen.add(id);
    if ((e.pattern as string) === '') throw new Error(`${id}: pattern is empty`);
    if (e.pattern === e.mutation) throw new Error(`${id}: the mutation changes nothing`);
    if (e.regex !== undefined && typeof e.regex !== 'boolean') {
      throw new Error(`${id}: "regex" must be true or false`);
    }
    const tests = e.tests;
    if (!Array.isArray(tests) || tests.length === 0 || !tests.every(isString)) {
      throw new Error(`${id}: "tests" must be a list of test files`);
    }
    if (e.regex === true) {
      try {
        new RegExp(e.pattern as string);
      } catch {
        throw new Error(`${id}: pattern is not a regular expression`);
      }
    }
    return {
      id,
      what: e.what as string,
      file: e.file as string,
      pattern: e.pattern as string,
      ...(e.regex === true ? { regex: true } : {}),
      mutation: e.mutation as string,
      tests: tests as string[],
    };
  });
}

/**
 * Files many tests depend on: the test setup and shared test helpers (`src/test/`,
 * `src/lib/test/`, `test-*.ts` such as `test-background.ts`), Vitest's configuration and the
 * packages.
 */
export function sharedByTests(path: string): boolean {
  return (
    ['vitest.config.ts', 'package.json', 'package-lock.json'].includes(path) ||
    /^src\/(lib\/)?test\//.test(path) ||
    /^src\/.*\btest-[^/]*\.ts$/.test(path)
  );
}

/**
 * The configuration every unit test is built with: Vitest's, the packages, and TypeScript's
 * and WXT's (Vitest builds with them; WXT's plugin reads `wxt.config.ts`). A change to one
 * runs all unit tests (`runsAllUnitTests` in `changed-checks.ts`) and tries every guard.
 */
export const TEST_CONFIGURATION = [
  'vitest.config.ts',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'wxt.config.ts',
];

/**
 * Files every guard depends on: the configuration of the tests (`TEST_CONFIGURATION`) and the
 * mutation spot check itself, which applies each mutation and judges its outcome. A change to
 * one can weaken any guard. A shared test helper is not one of them: it weakens the guards
 * whose tests import it (`testsReaching`). The list is not one either: a change to it is read
 * entry by entry (`guardsTouchedBy`).
 */
export function sharedByGuards(path: string): boolean {
  return (
    TEST_CONFIGURATION.includes(path) ||
    ['scripts/mutate.mjs', 'src/lib/mutate-check.ts'].includes(path)
  );
}

/**
 * The setup files of `vitest.config.ts` (`test.setupFiles`, without WXT's virtual one): every
 * test runs them first, as if it imported them. `mutate-check.test.ts` compares the two.
 */
export const SETUP_FILES = ['src/test/machine.ts', 'src/test/setup.ts'];

/** A file of the repository and its text. */
export interface SourceFile {
  path: string;
  source: string;
}

/**
 * Files whose dependencies `dependencies` reads: code, styles and data. `scripts/mutate.mjs`
 * reads these of the repository.
 */
export function isSourceFile(path: string): boolean {
  return /\.(ts|js|mjs|cjs|svelte|json|css|html)$/.test(path);
}

/**
 * The modules a file names: static imports and re-exports at the start of a line (not those
 * in a test's texts), `import()` with a fixed text, and the modules Vitest's `vi.mock` family
 * loads. Packages too; `resolveImport` leaves them out.
 */
export function importsOf(source: string): string[] {
  const found = new Set<string>();
  for (const match of source.matchAll(
    /^[ \t]*(?:<script[^>]*>[ \t]*)?(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s*)?['"]([^'"\n]+)['"]|\bimport\s*\(\s*['"]([^'"\n]+)['"]\s*\)|\bvi\.(?:mock|doMock|unmock|doUnmock|importActual|importMock)\(\s*['"]([^'"\n]+)['"]/gm,
  )) {
    found.add((match[1] ?? match[2] ?? match[3]) as string);
  }
  return [...found];
}

/** The endings tried for a module named without one (or with `.js` for a `.ts` file). */
const ENDINGS = [
  '',
  '.ts',
  '.js',
  '.mjs',
  '.svelte',
  '.svelte.ts',
  '.json',
  '/index.ts',
  '/index.js',
];

/**
 * The file of the repository a module name in `from` means, or `null` for a package (or
 * Node's own modules). `undefined`: a name of the repository (relative, or WXT's `@/`, `~/`,
 * `@@/`, `~~/`) for which no file `exists`. Paths relative to the repository, with `/`.
 */
export function resolveImport(
  from: string,
  name: string,
  exists: (path: string) => boolean,
): string | null | undefined {
  const bare = name.replace(/[?#].*$/, '');
  let start: string;
  if (bare.startsWith('./') || bare.startsWith('../')) {
    start = `${from.slice(0, from.lastIndexOf('/') + 1)}${bare}`;
  } else if (/^[@~]\//.test(bare) || bare === '@' || bare === '~') {
    start = `src/${bare.slice(2)}`;
  } else if (/^(@@|~~)\//.test(bare)) {
    start = bare.slice(3);
  } else {
    return null;
  }
  const parts: string[] = [];
  for (const part of start.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  const path = parts.join('/');
  const candidates = [
    ...ENDINGS.map((ending) => `${path}${ending}`),
    ...(path.endsWith('.js') ? [path.replace(/\.js$/, '.ts')] : []),
  ];
  return candidates.find(exists);
}

/** The names of a file's imports that `resolveImport` finds no file for. */
export interface Unresolved {
  from: string;
  name: string;
}

/**
 * Which files each file depends on: those it imports (`importsOf`, `resolveImport`), and for
 * a test or a shared test helper (`sharedByTests`) also the helpers (`isTestHelper`) whose
 * name with its ending it holds, as a test does that reads a helper's data instead of
 * importing it. `unresolved`: names of the repository
 * that lead to no file (`mutate-check.test.ts` holds the repository to none).
 */
export function dependencies(files: readonly SourceFile[]): {
  uses: Map<string, Set<string>>;
  unresolved: Unresolved[];
} {
  const paths = new Set(files.map((file) => file.path));
  const exists = (path: string) => paths.has(path);
  const helpers = files.filter((file) => isTestHelper(file.path)).map((file) => file.path);
  const uses = new Map<string, Set<string>>();
  const unresolved: Unresolved[] = [];
  for (const { path, source } of files) {
    const used = new Set<string>();
    for (const name of path.endsWith('.json') ? [] : importsOf(source)) {
      const target = resolveImport(path, name, exists);
      if (target === undefined) unresolved.push({ from: path, name });
      else if (target !== null && target !== path) used.add(target);
    }
    // Only tests and helpers read a helper's data; the code under test names them in its
    // comments at most.
    const reads = isTest(path) || sharedByTests(path);
    for (const helper of reads ? helpers : []) {
      if (helper !== path && source.includes(helper.slice(helper.lastIndexOf('/') + 1)))
        used.add(helper);
    }
    uses.set(path, used);
  }
  return { uses, unresolved };
}

/** A test file of Vitest (`vitest.config.ts`: `src/**\/*.test.ts`, `eslint-rules/**\/*.test.js`). */
const isTest = (path: string) => /\.test\.(ts|js)$/.test(path);

/**
 * A shared test helper (`sharedByTests`) that is not a test itself and not shared by every
 * guard (`sharedByGuards`): a change to it weakens the guards whose tests import it.
 */
export function isTestHelper(path: string): boolean {
  return sharedByTests(path) && !isTest(path) && !sharedByGuards(path);
}

/**
 * Which tests a change to the shared test helpers `helpers` can weaken: a predicate for a
 * test file or a folder of tests (a guard's `tests`) that holds when the test, or a test in
 * the folder, depends on one of them, also through other files (`dependencies`). A guarded
 * file that depends on one counts the same way. `undefined` means every test: when a setup
 * file (`SETUP_FILES`, run before every test) depends on one, and when no file depends on a
 * helper at all (it may be read in a way `dependencies` does not see).
 */
export function testsReaching(
  helpers: readonly string[],
  files: readonly SourceFile[],
): ((target: string) => boolean) | undefined {
  const { uses } = dependencies(files);
  const usedBy = new Map<string, string[]>();
  for (const [path, used] of uses) {
    for (const target of used) usedBy.set(target, [...(usedBy.get(target) ?? []), path]);
  }
  if (helpers.some((helper) => (usedBy.get(helper) ?? []).length === 0)) return undefined;
  const reached = new Set<string>();
  const queue = [...helpers];
  while (queue.length > 0) {
    const path = queue.pop() as string;
    if (reached.has(path)) continue;
    reached.add(path);
    queue.push(...(usedBy.get(path) ?? []));
  }
  if (SETUP_FILES.some((setup) => reached.has(setup))) return undefined;
  return (target: string) => {
    const t = target.replaceAll('\\', '/').replace(/\/$/, '');
    if (reached.has(t)) return true;
    return [...reached].some((path) => path.startsWith(`${t}/`) && isTest(path));
  };
}

const GUARDS_FILE = 'scripts/guards.json';

/**
 * The guards a change can have weakened: those whose file or one of whose tests (a file, or a
 * folder with tests) is among `changed` (paths relative to the repository, with `/` or a
 * backslash), and all of them when a file they share changed (`sharedByGuards`). When the
 * list itself changed, the entries that are new or differ from `before` (the list at the
 * start of the change, by id); without `before` (no list then, or one that cannot be read)
 * all of them. When a shared test helper changed (`isTestHelper`), the guards whose tests
 * depend on it (`testsReaching`, from `files`: the files of the repository with their text);
 * without `files`, or when `testsReaching` cannot tell, all of them. Other files the guarded
 * file or its tests import are not followed. For day-to-day work (`--changed-since`); a
 * release tries every guard.
 */
export function guardsTouchedBy(
  guards: readonly Guard[],
  changed: Iterable<string>,
  before?: readonly Guard[],
  files?: readonly SourceFile[],
): Guard[] {
  const slash = (path: string) => path.replaceAll('\\', '/');
  const paths = [...new Set([...changed].map(slash))];
  const listChanged = paths.includes(GUARDS_FILE);
  if (paths.some(sharedByGuards) || (listChanged && before === undefined)) return [...guards];
  const helpers = paths.filter(isTestHelper);
  let reaches: (target: string) => boolean = () => false;
  if (helpers.length > 0) {
    const reaching = files === undefined ? undefined : testsReaching(helpers, files);
    if (reaching === undefined) return [...guards];
    reaches = reaching;
  }
  // Both lists come from `parseGuards`, which writes the fields in one order.
  const old = new Map((before ?? []).map((g) => [g.id, JSON.stringify(g)]));
  const isNewOrChanged = (guard: Guard) =>
    listChanged && old.get(guard.id) !== JSON.stringify(guard);
  const touches = (target: string) => {
    const t = slash(target).replace(/\/$/, '');
    return paths.some((path) => path === t || path.startsWith(`${t}/`));
  };
  return guards.filter(
    (guard) =>
      isNewOrChanged(guard) ||
      touches(guard.file) ||
      guard.tests.some(touches) ||
      reaches(guard.file) ||
      guard.tests.some(reaches),
  );
}

export type Mutated =
  { ok: true; source: string } | { ok: false; problem: 'not-found' | 'ambiguous' | 'unchanged' };

/**
 * Applies a guard's mutation to the file's text: the pattern must be found exactly once (a
 * moved or doubled line is a problem of the list, not a survivor), and change something.
 */
export function applyMutation(source: string, guard: Guard): Mutated {
  const found: { at: number; length: number }[] = [];
  if (guard.regex) {
    for (const match of source.matchAll(new RegExp(guard.pattern, 'g'))) {
      found.push({ at: match.index, length: match[0].length });
    }
  } else {
    for (
      let at = source.indexOf(guard.pattern);
      at >= 0;
      at = source.indexOf(guard.pattern, at + 1)
    ) {
      found.push({ at, length: guard.pattern.length });
    }
  }
  if (found.length === 0) return { ok: false, problem: 'not-found' };
  if (found.length > 1) return { ok: false, problem: 'ambiguous' };
  const { at, length } = found[0]!;
  // The replacement is taken as text, `$` has no meaning in it.
  const next = source.slice(0, at) + guard.mutation + source.slice(at + length);
  return next === source ? { ok: false, problem: 'unchanged' } : { ok: true, source: next };
}

/** What happened with one guard. */
export type Outcome = 'caught' | 'survived' | 'broken';

/** What a run of the tests said, read from Vitest's JSON report. */
export interface RunReport {
  /** The messages of the tests that failed, one per test (its first). */
  failures: string[];
  /** Test files that could not be run at all (an import that failed, a syntax error). */
  brokenFiles: number;
}

/**
 * Reads Vitest's JSON report (`--reporter=json`); undefined for what is no such report (the
 * run ended before it wrote one).
 */
export function parseRunReport(text: string): RunReport | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    // ignore: no report; the caller counts the run as broken, never as caught.
    return undefined;
  }
  const files = (raw as { testResults?: unknown } | null)?.testResults;
  if (!Array.isArray(files)) return undefined;
  const report: RunReport = { failures: [], brokenFiles: 0 };
  for (const file of files as { status?: unknown; assertionResults?: unknown }[]) {
    const tests = Array.isArray(file.assertionResults) ? file.assertionResults : [];
    const failed = (tests as { status?: unknown; failureMessages?: unknown }[]).filter(
      (test) => test.status === 'failed',
    );
    for (const test of failed) {
      const messages = Array.isArray(test.failureMessages) ? test.failureMessages : [];
      report.failures.push(messages.filter(isString)[0] ?? '');
    }
    if (file.status === 'failed' && failed.length === 0) report.brokenFiles++;
  }
  return report;
}

/**
 * The test files Vitest's JSON report names as passed, with `/` in their paths (Vitest gives
 * them absolute): for the run of all guards' tests at once without a change.
 */
export function passedFiles(text: string): Set<string> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    // ignore: no report, no file passed.
    return new Set();
  }
  const files = (raw as { testResults?: unknown } | null)?.testResults;
  if (!Array.isArray(files)) return new Set();
  return new Set(
    (files as { name?: unknown; status?: unknown }[])
      .filter((file) => file.status === 'passed' && isString(file.name))
      .map((file) => (file.name as string).replaceAll('\\', '/')),
  );
}

/** The message of a test that Vitest stopped for taking too long. */
const TIMED_OUT = /^(Error: )?(Test|Hook) timed out in \d+ ?ms/;

/** The message of a step over its time budget (`expectInBudget`, `src/lib/test/large.ts`). */
const OVER_BUDGET = /: took \d+ ms, budget \d+ ms\b/;

/** The longest part of a failure's message `outcomeOf` names: its first line, shortened. */
const SHOWN = 160;

/**
 * Whether a run of the tests caught the mutation. A passing run did not; a run in which a
 * test failed a check did, and the first such failure is named. Everything else says nothing
 * about the guard and is `broken`: a run without a report (crashed, stopped), a test file
 * that could not be run, or only timeouts and time budgets (a busy machine fails a test that
 * way too).
 */
export function outcomeOf(
  exitCode: number | null,
  report: RunReport | undefined,
): { outcome: Outcome; detail?: string } {
  if (exitCode === 0) return { outcome: 'survived' };
  if (!report) return { outcome: 'broken', detail: 'the test run ended without a report' };
  const evidence = report.failures.find(
    (message) => !TIMED_OUT.test(message) && !OVER_BUDGET.test(message),
  );
  if (evidence !== undefined) {
    const line = evidence.split('\n')[0]?.trim() ?? '';
    return {
      outcome: 'caught',
      detail: line.length > SHOWN ? `${line.slice(0, SHOWN - 1)}…` : line,
    };
  }
  if (report.failures.some((message) => OVER_BUDGET.test(message))) {
    return {
      outcome: 'broken',
      detail: 'tests only timed out or went over a time budget, none failed a check',
    };
  }
  if (report.failures.length > 0) {
    return { outcome: 'broken', detail: 'tests only timed out, none failed a check' };
  }
  return {
    outcome: 'broken',
    detail:
      report.brokenFiles > 0
        ? 'a test file could not be run, no test failed'
        : 'the run failed, but no test did',
  };
}

/** The report lines and whether the list passes: every guard caught, none broken. */
export function summarize(results: readonly { id: string; outcome: Outcome; detail?: string }[]): {
  lines: string[];
  failed: boolean;
} {
  const lines = results.map(
    ({ id, outcome, detail }) =>
      `${outcome === 'caught' ? 'caught  ' : outcome === 'survived' ? 'SURVIVED' : 'BROKEN  '} ${id}${detail ? ` (${detail})` : ''}`,
  );
  const bad = results.filter((r) => r.outcome !== 'caught').length;
  lines.push(
    `${results.length - bad} of ${results.length} caught${bad > 0 ? `, ${bad} not` : ''}.`,
  );
  return { lines, failed: bad > 0 };
}
