/**
 * The coverage rule for new and changed files (CONTRIBUTING.md, "Tests"): a new or changed
 * logic file has at least 90 % of its lines and 80 % of its branches covered. A changed file
 * below that keeps at least the numbers in `coverage-baseline.json`, and the lines the change
 * adds or alters are covered to 90 %. Pure rules; `scripts/check-coverage.mjs` feeds them with
 * the coverage reports and `git diff`.
 */

/** The mark every new or changed file meets, in percent. */
export const MARK = { lines: 90, branches: 80 } as const;

/** The share of the lines a change adds or alters that a file below the mark covers. */
export const CHANGED_LINES_MARK = 90;

/** Logic files the rule holds for; `COVERAGE_EXCLUDE` takes some out again. */
const COVERAGE_SCOPE = ['src/lib/**/*.ts', 'src/entrypoints/**/*.ts', 'server/src/**/*.ts'];

/** Files without coverage, also for `vitest.config.ts`. */
export const COVERAGE_EXCLUDE = [
  '**/*.test.ts',
  '**/*.d.ts',
  // Only start-up wiring.
  'src/entrypoints/*/main.ts',
  'src/entrypoints/background.ts',
  // Texts; the type check holds them complete.
  'src/lib/i18n/messages/**',
  // Test helpers.
  'src/test/**',
  'src/lib/test/**',
  'src/lib/tree/test-tree.ts',
  'src/lib/background/test-background.ts',
  'src/lib/background/test-places.ts',
  // Only wires browser events to the modules next to it, where the logic is counted.
  'src/lib/background/tracker.ts',
];

/** A glob with `*` (inside one folder) and `**` (any folders) as a regular expression. */
export function globToRegExp(glob: string): RegExp {
  let source = '';
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i] as string;
    if (glob.startsWith('**/', i)) {
      source += '(?:.*/)?';
      i += 2;
    } else if (glob.startsWith('**', i)) {
      source += '.*';
      i += 1;
    } else if (char === '*') source += '[^/]*';
    else source += char.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

const scope = COVERAGE_SCOPE.map(globToRegExp);
const excluded = COVERAGE_EXCLUDE.map(globToRegExp);

/** Whether the rule holds for a file (a path relative to the repository, with `/`). */
export function inScope(path: string): boolean {
  return scope.some((re) => re.test(path)) && !excluded.some((re) => re.test(path));
}

/** A file's coverage: percentages and the hits per executable line. */
export interface FileCoverage {
  lines: number;
  branches: number;
  lineHits: Map<number, number>;
}

const percent = (covered: number, total: number) =>
  total === 0 ? 100 : Math.floor((covered / total) * 10000) / 100;

function summarize(lineHits: Map<number, number>, branchHits: number[]): FileCoverage {
  const linesCovered = [...lineHits.values()].filter((hits) => hits > 0).length;
  return {
    lines: percent(linesCovered, lineHits.size),
    branches: percent(branchHits.filter((hits) => hits > 0).length, branchHits.length),
    lineHits,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const ownValues = (value: unknown): unknown[] => (isRecord(value) ? Object.values(value) : []);

/**
 * The files of a `coverage-final.json` (Istanbul's format, as Vitest writes it), keyed by
 * their path relative to `root`. Lines count as Istanbul counts them: the line a statement
 * starts on, with the highest count of its statements.
 */
export function fromIstanbul(report: unknown, root: string): Map<string, FileCoverage> {
  const files = new Map<string, FileCoverage>();
  const base = normalize(root).replace(/\/?$/, '/');
  for (const entry of ownValues(report)) {
    if (!isRecord(entry) || typeof entry.path !== 'string') continue;
    const statements = isRecord(entry.statementMap) ? entry.statementMap : {};
    const counts = isRecord(entry.s) ? entry.s : {};
    const lineHits = new Map<number, number>();
    for (const [id, statement] of Object.entries(statements)) {
      const line = isRecord(statement) && isRecord(statement.start) ? statement.start.line : 0;
      const count = Object.hasOwn(counts, id) ? counts[id] : 0;
      if (typeof line !== 'number' || typeof count !== 'number') continue;
      lineHits.set(line, Math.max(lineHits.get(line) ?? 0, count));
    }
    const branchHits = ownValues(entry.b).flatMap((arms) =>
      Array.isArray(arms) ? arms.filter((hits): hits is number => typeof hits === 'number') : [],
    );
    const path = normalize(entry.path);
    const relative = path.toLowerCase().startsWith(base.toLowerCase())
      ? path.slice(base.length)
      : path;
    files.set(relative, summarize(lineHits, branchHits));
  }
  return files;
}

/** The files of an lcov report (Node's test runner writes one), with `prefix` before each path. */
export function fromLcov(text: string, prefix: string): Map<string, FileCoverage> {
  const files = new Map<string, FileCoverage>();
  let path: string | undefined;
  let lineHits = new Map<number, number>();
  let branchHits: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    const key = colon < 0 ? line : line.slice(0, colon);
    const value = line.slice(colon + 1);
    if (key === 'SF') {
      path = prefix + normalize(value);
      lineHits = new Map();
      branchHits = [];
    } else if (key === 'DA') {
      const [number, hits] = value.split(',').map(Number);
      if (Number.isInteger(number) && Number.isFinite(hits))
        lineHits.set(number as number, hits as number);
    } else if (key === 'BRDA') {
      const hits = value.split(',')[3];
      branchHits.push(hits === undefined || hits === '-' ? 0 : Number(hits) || 0);
    } else if (key === 'end_of_record' && path !== undefined) {
      files.set(path, summarize(lineHits, branchHits));
      path = undefined;
    }
  }
  return files;
}

function normalize(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** A file in a diff: whether it is new, its old path if renamed, and its new or changed lines. */
export interface ChangedFile {
  added: boolean;
  renamedFrom?: string;
  lines: number[];
}

/**
 * The files a `git diff --unified=0` adds or changes, with the line numbers on the new side.
 * Deleted files are left out.
 */
export function parseDiff(text: string): Map<string, ChangedFile> {
  const files = new Map<string, ChangedFile>();
  let current: ChangedFile | undefined;
  let added = false;
  let deleted = false;
  let renamedFrom: string | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      current = undefined;
      added = false;
      deleted = false;
      renamedFrom = undefined;
      // A file renamed without a change has no `+++` line: take its name from here.
      const rename = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      if (rename && rename[1] !== rename[2]) {
        renamedFrom = rename[1];
        current = { added: false, renamedFrom, lines: [] };
        files.set(rename[2] as string, current);
      }
    } else if (line.startsWith('new file mode')) {
      added = true;
      if (current) current.added = true;
    } else if (line.startsWith('deleted file mode')) deleted = true;
    else if (line.startsWith('+++ ')) {
      if (deleted || !line.startsWith('+++ b/')) continue;
      const path = line.slice('+++ b/'.length);
      current = files.get(path) ?? { added, lines: [] };
      if (renamedFrom !== undefined) current.renamedFrom = renamedFrom;
      current.added = added;
      files.set(path, current);
    } else if (line.startsWith('@@') && current) {
      const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (!hunk) continue;
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      for (let n = start; n < start + count; n++) current.lines.push(n);
    }
  }
  return files;
}

/** Per-file numbers for the files below the mark, as `coverage-baseline.json` holds them. */
export type Baseline = Record<string, { lines: number; branches: number }>;

/** A baseline read from JSON: only well-formed entries count. */
export function parseBaseline(value: unknown): Baseline {
  const baseline: Baseline = {};
  if (!isRecord(value)) return baseline;
  for (const [path, entry] of Object.entries(value)) {
    if (isRecord(entry) && typeof entry.lines === 'number' && typeof entry.branches === 'number')
      // Defined, not assigned: a name like `__proto__` stays an entry of its own.
      Object.defineProperty(baseline, path, {
        value: { lines: entry.lines, branches: entry.branches },
        enumerable: true,
        writable: true,
        configurable: true,
      });
  }
  return baseline;
}

const meetsMark = (file: { lines: number; branches: number }) =>
  file.lines >= MARK.lines && file.branches >= MARK.branches;

const lookup = (baseline: Baseline, path: string | undefined) =>
  path !== undefined && Object.hasOwn(baseline, path) ? baseline[path] : undefined;

/** The share of the given lines that are covered, among those that can be executed. */
export function changedLinesCovered(file: FileCoverage, lines: readonly number[]): number {
  const executable = lines.filter((line) => file.lineHits.has(line));
  const covered = executable.filter((line) => (file.lineHits.get(line) ?? 0) > 0);
  return percent(covered.length, executable.length);
}

/**
 * Percentage points a file may lie under its baseline: V8 counts a few branches differently
 * on Windows and Linux, so the same code measures a little apart (0.3 points seen in CI).
 */
export const BASELINE_SLACK = 1;

const NOT_MEASURED = 'no coverage measured (run npm run coverage, and npm test in server/, first)';

const format = (file: { lines: number; branches: number }) =>
  `${file.lines} % lines, ${file.branches} % branches`;

/**
 * What breaks the rule: new and changed files in scope below the mark (unless a changed file
 * keeps its baseline and covers its changed lines), any file below its baseline, and a file
 * of the baseline that the reports do not have although it is still there (`exists`): not
 * measured is not "fine" (a test run left out, as the server's).
 */
export function coverageProblems(
  coverage: ReadonlyMap<string, FileCoverage>,
  changes: ReadonlyMap<string, ChangedFile>,
  baseline: Baseline,
  exists: (path: string) => boolean = () => true,
): string[] {
  const problems: string[] = [];
  for (const [path, change] of changes) {
    if (!inScope(path)) continue;
    const file = coverage.get(path);
    if (!file) {
      problems.push(`${path}: ${NOT_MEASURED}`);
      continue;
    }
    if (meetsMark(file)) continue;
    const before = change.added
      ? undefined
      : (lookup(baseline, path) ?? lookup(baseline, change.renamedFrom));
    if (!before) {
      problems.push(
        `${path}: ${format(file)}; a new or changed file needs ${MARK.lines} % and ${MARK.branches} %`,
      );
      continue;
    }
    const changed = changedLinesCovered(file, change.lines);
    if (changed < CHANGED_LINES_MARK)
      problems.push(
        `${path}: ${changed} % of the changed lines covered; a file below the mark needs ${CHANGED_LINES_MARK} %`,
      );
  }
  const byPath = Object.entries(baseline).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [path, before] of byPath) {
    const file = coverage.get(path);
    if (!file) {
      // A file that is gone needs no numbers; its entry goes with the next baseline.
      if (exists(path) && !changes.has(path)) problems.push(`${path}: ${NOT_MEASURED}`);
      continue;
    }
    if (
      file.lines < before.lines - BASELINE_SLACK ||
      file.branches < before.branches - BASELINE_SLACK
    )
      problems.push(`${path}: ${format(file)}, fell below the baseline (${format(before)})`);
  }
  return problems;
}

/**
 * The baseline after a run: every file in scope below the mark, with numbers that never fall
 * below the old baseline's (a fall is a problem to fix, not a new baseline). A file of the
 * old baseline that the reports do not have keeps its numbers as long as it is still there
 * (`exists`): a run without one of the reports must not drop it. Sorted by path.
 */
export function nextBaseline(
  coverage: ReadonlyMap<string, FileCoverage>,
  old: Baseline,
  exists: (path: string) => boolean = () => false,
): Baseline {
  const next: Baseline = {};
  const kept = Object.keys(old).filter((path) => !coverage.has(path) && exists(path));
  for (const path of [...coverage.keys(), ...kept].sort()) {
    const before = lookup(old, path);
    const file = coverage.get(path) ?? before;
    if (!file || !inScope(path) || meetsMark(file)) continue;
    // Defined, not assigned, as in `parseBaseline`.
    Object.defineProperty(next, path, {
      value: {
        lines: Math.max(file.lines, before?.lines ?? 0),
        branches: Math.max(file.branches, before?.branches ?? 0),
      },
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return next;
}
