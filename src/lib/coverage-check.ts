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
  /** Per line a statement starts on: the highest count of those statements. */
  lineHits: Map<number, number>;
  /**
   * Per line a branch arm starts on: the highest count of those arms. Line coverage knows only
   * the lines statements start on; a condition on the second line of a statement is known here.
   */
  armHits?: Map<number, number>;
  /** How many branch arms ran and how many there are, for a total over many files. */
  arms?: { covered: number; total: number };
}

/** A share in percent, rounded down to two decimals; nothing to cover counts as covered. */
export const percent = (covered: number, total: number) =>
  total === 0 ? 100 : Math.floor((covered / total) * 10000) / 100;

/** One branch arm: the line it starts on and how often it ran. */
interface Arm {
  line: number;
  hits: number;
}

function summarize(lineHits: Map<number, number>, arms: readonly Arm[]): FileCoverage {
  const linesCovered = [...lineHits.values()].filter((hits) => hits > 0).length;
  const armHits = new Map<number, number>();
  for (const { line, hits } of arms) armHits.set(line, Math.max(armHits.get(line) ?? 0, hits));
  const armsCovered = arms.filter((arm) => arm.hits > 0).length;
  return {
    lines: percent(linesCovered, lineHits.size),
    branches: percent(armsCovered, arms.length),
    lineHits,
    armHits,
    arms: { covered: armsCovered, total: arms.length },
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
    // Each arm with the line its location starts on (0 where the map has none).
    const branches = isRecord(entry.branchMap) ? entry.branchMap : {};
    const armCounts = isRecord(entry.b) ? entry.b : {};
    const arms: Arm[] = Object.entries(armCounts).flatMap(([id, counts]) => {
      if (!Array.isArray(counts)) return [];
      const branch = Object.hasOwn(branches, id) ? branches[id] : undefined;
      const locations = isRecord(branch) && Array.isArray(branch.locations) ? branch.locations : [];
      return counts.flatMap((hits: unknown, index) => {
        if (typeof hits !== 'number') return [];
        const location: unknown = locations[index];
        const line =
          isRecord(location) && isRecord(location.start) ? location.start.line : undefined;
        return [{ line: typeof line === 'number' ? line : 0, hits }];
      });
    });
    const path = normalize(entry.path);
    const relative = path.toLowerCase().startsWith(base.toLowerCase())
      ? path.slice(base.length)
      : path;
    files.set(relative, summarize(lineHits, arms));
  }
  return files;
}

/** The files of an lcov report (Node's test runner writes one), with `prefix` before each path. */
export function fromLcov(text: string, prefix: string): Map<string, FileCoverage> {
  const files = new Map<string, FileCoverage>();
  let path: string | undefined;
  let lineHits = new Map<number, number>();
  let arms: Arm[] = [];
  for (const line of text.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    const key = colon < 0 ? line : line.slice(0, colon);
    const value = line.slice(colon + 1);
    if (key === 'SF') {
      path = prefix + normalize(value);
      lineHits = new Map();
      arms = [];
    } else if (key === 'DA') {
      const [number, hits] = value.split(',').map(Number);
      if (Number.isInteger(number) && Number.isFinite(hits))
        lineHits.set(number as number, hits as number);
    } else if (key === 'BRDA') {
      // `BRDA:line,block,branch,hits`, with `-` for an arm never reached.
      const [line, , , hits] = value.split(',');
      arms.push({
        line: Number(line) || 0,
        hits: hits === undefined || hits === '-' ? 0 : Number(hits) || 0,
      });
    } else if (key === 'end_of_record' && path !== undefined) {
      files.set(path, summarize(lineHits, arms));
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

/**
 * The part of the baseline a run of only some tests can judge: the entries of the changed
 * files, under their name or the name they were renamed from (`--only-changed` of
 * `scripts/check-coverage.mjs`), and the server's once something of the server changed: its
 * tests always run whole. The numbers of any other file come from the tests that happened to
 * run (`partialRise` says what they still show).
 */
export function baselineOfChanges(
  baseline: Baseline,
  changes: ReadonlyMap<string, ChangedFile>,
): Baseline {
  const kept: Baseline = {};
  const server = [...changes.keys()].some((path) => path.startsWith('server/'))
    ? Object.keys(baseline).filter((path) => path.startsWith('server/'))
    : [];
  for (const [path, change] of [
    ...changes,
    ...server.map((path): [string, ChangedFile] => [path, { added: false, lines: [] }]),
  ]) {
    for (const name of [path, change.renamedFrom]) {
      const entry = lookup(baseline, name);
      if (name !== undefined && entry !== undefined) {
        Object.defineProperty(kept, name, {
          value: entry,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
  }
  return kept;
}

/**
 * What a run of only some tests says about the files of the baseline that no change touched
 * (`unchanged`: the entries `baselineOfChanges` leaves out). The other tests can only add to
 * the lines covered, so a number above the baseline by more than `slack` did rise (`risen`).
 * Where these tests ran something of the file and the number is not above, the rise may come
 * from them and the others together, or the number may have fallen: `open`, for the full run
 * to say. A file they ran nothing of keeps its number: the change reaches it with no test.
 * The server's entries are left out: its tests run whole once something of it changed.
 */
export function partialRise(
  coverage: ReadonlyMap<string, FileCoverage>,
  unchanged: Baseline,
  slack = BASELINE_SLACK,
): { risen: string[]; open: string[] } {
  const ours = (path: string) => !path.startsWith('server/');
  const risen = risenFiles(coverage, unchanged, slack).filter(ours);
  const open = Object.keys(unchanged)
    .filter((path) => ours(path) && !risen.includes(path) && (coverage.get(path)?.lines ?? 0) > 0)
    .sort();
  return { risen, open };
}

/** Whether a file meets the mark for new and changed files. */
export const meetsMark = (file: { lines: number; branches: number }) =>
  file.lines >= MARK.lines && file.branches >= MARK.branches;

const lookup = (baseline: Baseline, path: string | undefined) =>
  path !== undefined && Object.hasOwn(baseline, path) ? baseline[path] : undefined;

/**
 * The share of the given lines that are covered, among those that can be executed: a line a
 * statement starts on counts with that statement, any other line with the branch arms that
 * start on it (a condition on the second line of a statement). A line with neither (a
 * comment, a type, the middle of an expression without a branch) is not counted; if no line
 * is left, the change counts as covered.
 */
export function changedLinesCovered(file: FileCoverage, lines: readonly number[]): number {
  const hitsOf = (line: number) => file.lineHits.get(line) ?? file.armHits?.get(line);
  const executable = lines.filter((line) => hitsOf(line) !== undefined);
  const covered = executable.filter((line) => (hitsOf(line) ?? 0) > 0);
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
 * The files of the baseline whose numbers rose: the baseline is behind, and
 * `--update-baseline` would raise it. With `slack`, only a rise by more than that many
 * points counts: a smaller one may be the difference between systems (`BASELINE_SLACK`),
 * which a baseline written on another system cannot take away. Sorted by path.
 */
export function risenFiles(
  coverage: ReadonlyMap<string, FileCoverage>,
  baseline: Baseline,
  slack = 0,
): string[] {
  return Object.keys(baseline)
    .filter((path) => {
      const file = coverage.get(path);
      const before = lookup(baseline, path);
      return (
        file !== undefined &&
        before !== undefined &&
        (file.lines > before.lines + slack || file.branches > before.branches + slack)
      );
    })
    .sort();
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
