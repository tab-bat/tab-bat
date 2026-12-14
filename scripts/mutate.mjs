// Mutation spot check (docs/RELEASING.md, step 1): for each guard in scripts/guards.json, the
// line is changed (removed or flipped), the tests named for it run, and one of them must fail
// a check. A guard whose mutation survives has no test that would notice its removal: add the
// test. A run that only timed out or could not start says nothing and counts as broken.
// Every file is put back as it was, also after an error or Ctrl+C; at the end git must show
// the same state as at the start. Minutes, not seconds: for releases, not for every push.
//
//   npm run mutate                  every guard
//   npm run mutate -- --only <id>   one guard (ids are in scripts/guards.json)
//   npm run mutate -- --changed-since <ref>   only the guards whose file or tests changed since
//                                   where this branch left <ref> (also changes not committed
//                                   yet), and the entries of guards.json added or changed
//                                   since; all after a change to a shared test helper, the
//                                   test setup, the packages or this check. For day-to-day work; the full
//                                   checks try every guard
//   npm run mutate -- --report <file>   also the outcome of each guard as JSON (for scripts/stats.mjs)
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  applyMutation,
  guardsTouchedBy,
  outcomeOf,
  parseGuards,
  parseRunReport,
  passedFiles,
  summarize,
} from '../src/lib/mutate-check.ts';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
// The report of each run, outside the repository: which tests failed, and with what.
const reportDir = mkdtempSync(join(tmpdir(), 'tab-bat-mutate-'));
const reportFile = join(reportDir, 'report.json');
const vitest = [
  'node_modules/vitest/vitest.mjs',
  'run',
  '--reporter=json',
  `--outputFile=${reportFile}`,
];

const argument = (name) =>
  process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined;
const only = argument('--only');
const since = argument('--changed-since');
const all = parseGuards(readFileSync('scripts/guards.json', 'utf8'));
let guards = only ? all.filter((g) => g.id === only) : all;
if (guards.length === 0) {
  console.error(only ? `No guard "${only}".` : 'No guards.');
  process.exit(1);
}
if (since) {
  const from = git('merge-base', since, 'HEAD').trim();
  const changed = [
    ...git('diff', '--name-only', '--no-renames', from).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter(Boolean);
  // The list where this branch left <ref>: its entries tell which ones are new or changed.
  let before;
  try {
    before = parseGuards(
      execFileSync('git', ['show', `${from}:scripts/guards.json`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        maxBuffer: 64 * 1024 * 1024,
      }),
    );
  } catch {
    // ignore: no list then, or one that cannot be read; every guard counts as changed.
  }
  guards = guardsTouchedBy(guards, changed, before);
  console.log(`${guards.length} of ${all.length} guards touched since ${since}.`);
  if (guards.length === 0) process.exit(0);
}

const files = [...new Set(guards.map((g) => g.file))];
const dirty = git('status', '--porcelain', '--', ...files).trim();
if (dirty) {
  console.error(`Files of the guards have changes; commit or undo them first:\n${dirty}`);
  process.exit(1);
}
const before = git('status', '--porcelain');

// The text of each file as it is, put back by `restore` (byte for byte, also line ends).
const originals = new Map(files.map((file) => [file, readFileSync(file)]));
function restore() {
  for (const [file, content] of originals) writeWithRetry(file, content);
}

// Windows may hold a file a moment after it was written (a virus scanner, the indexer): a
// failed write is tried again for a few seconds instead of ending the run with the file
// still changed.
function writeWithRetry(file, content) {
  for (let attempt = 1; ; attempt++) {
    try {
      writeFileSync(file, content);
      return;
    } catch (error) {
      if (attempt >= 20 || !['UNKNOWN', 'EBUSY', 'EPERM', 'EACCES'].includes(error.code)) {
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
}
process.on('exit', () => {
  restore();
  rmSync(reportDir, { recursive: true, force: true });
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    restore();
    process.exit(130);
  });
}

/** Runs the tests: the exit code, and what the report says (undefined without one). */
function run(tests) {
  rmSync(reportFile, { force: true });
  const { status } = spawnSync(process.execPath, [...vitest, ...tests], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
    timeout: 10 * 60_000,
  });
  let report;
  try {
    report = parseRunReport(readFileSync(reportFile, 'utf8'));
  } catch {
    // No report: the run ended before it wrote one.
  }
  return { status, report };
}

const results = [];
const started = Date.now();
try {
  // The tests pass without the mutation, else "fails" would say nothing. First all of them in
  // one run (Vitest runs each file on its own, so a file passes there as it would alone);
  // the test files of a guard that did not all pass there are run again alone, so that a
  // busy run does not count against a guard.
  const baseline = new Map();
  const allTests = [...new Set(guards.flatMap((g) => g.tests))];
  console.log(`Without a change: ${allTests.length} test files at once`);
  run(allTests);
  // Paths compared without case on Windows: Vitest and Node may spell the drive apart.
  const key = (path) => (process.platform === 'win32' ? path.toLowerCase() : path);
  let passed = new Set();
  try {
    passed = new Set([...passedFiles(readFileSync(reportFile, 'utf8'))].map(key));
  } catch {
    // ignore: no report; each guard's tests run alone below.
  }
  const slash = (path) => key(resolve(path).replaceAll('\\', '/'));
  for (const guard of guards) {
    const tests = guard.tests.join(' ');
    if (baseline.has(tests)) continue;
    if (guard.tests.every((test) => passed.has(slash(test)))) {
      baseline.set(tests, true);
      continue;
    }
    console.log(`Without a change: ${tests}`);
    const result = run(guard.tests);
    baseline.set(tests, result.status === 0);
    if (result.status !== 0) console.log(`Tests fail without any change: ${tests}`);
  }
  for (const guard of guards) {
    const stamp = Date.now();
    let outcome;
    let detail;
    if (!baseline.get(guard.tests.join(' '))) {
      outcome = 'broken';
      detail = 'its tests fail without the mutation';
    } else {
      const mutated = applyMutation(originals.get(guard.file).toString('utf8'), guard);
      if (!mutated.ok) {
        outcome = 'broken';
        detail = mutated.problem;
      } else {
        writeWithRetry(guard.file, mutated.source);
        try {
          const result = run(guard.tests);
          ({ outcome, detail } = outcomeOf(result.status, result.report));
        } finally {
          restore();
        }
      }
    }
    results.push({ id: guard.id, outcome, detail });
    console.log(
      `${outcome === 'caught' ? 'caught  ' : outcome === 'survived' ? 'SURVIVED' : 'BROKEN  '} ${guard.id} (${Math.round((Date.now() - stamp) / 1000)} s)${detail ? `: ${detail}` : ''}`,
    );
  }
  console.log(`\nTook ${Math.round((Date.now() - started) / 1000)} s.`);
} finally {
  restore();
}

const after = git('status', '--porcelain');
if (after !== before) {
  console.error(`git shows other changes than before:\n${after}`);
  process.exit(1);
}
const outcomeFile = argument('--report');
if (outcomeFile) {
  mkdirSync(dirname(outcomeFile), { recursive: true });
  writeFileSync(
    outcomeFile,
    `${JSON.stringify(
      results.map(({ id, outcome }) => ({ id, outcome })),
      null,
      2,
    )}\n`,
  );
}
const { lines, failed } = summarize(results);
console.log(lines.join('\n'));
process.exit(failed ? 1 : 0);
