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

/** Whether a run of the tests caught the mutation: a failing run did. */
export function outcomeOf(exitCode: number | null): Outcome {
  return exitCode === 0 ? 'survived' : 'caught';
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
