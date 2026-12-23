// Mutation spot check (docs/RELEASING.md, step 1): for each guard in scripts/guards.json, the
// line is changed (removed or flipped), the tests named for it run, and one of them must fail
// a check. A guard whose mutation survives has no test that would notice its removal: add the
// test. A run that only timed out or could not start says nothing and counts as broken.
//
// The mutations are made in copies, never in this tree: each worker is a git worktree of HEAD
// in the temp folder, with the changes not committed yet copied in and the packages linked
// (node_modules of its own, with a junction per package, so that Vite's caches stay apart,
// and a configuration that lets Vite load files from the packages' real folders).
// Each worker takes the next guard, changes the line, runs its tests and puts the line back;
// a guard's outcome depends on its copy alone. Its tests first pass there without a change.
// At the end the workers are removed and git must show the same state as at the start; a
// worker left by a run that was stopped is removed by the next run.
//
//   npm run mutate                  every guard
//   npm run mutate -- --only <id>   one guard (ids are in scripts/guards.json)
//   npm run mutate -- --changed-since <ref>   only the guards whose file or tests changed since
//                                   where this branch left <ref> (also changes not committed
//                                   yet), and the entries of guards.json added or changed
//                                   since; after a change to a shared test helper, those whose
//                                   tests import it (also through other files); all after a
//                                   change to the test setup, the packages or this check. For
//                                   day-to-day work; the full checks try every guard
//   npm run mutate -- --workers <n> guards at once (default 2, or TAB_BAT_MUTATE_WORKERS)
//   npm run mutate -- --report <file>   also the outcome of each guard as JSON (for scripts/stats.mjs)
//
// It runs at a lower priority (below normal), so that the computer stays usable meanwhile.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, constants, setPriority, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import {
  applyMutation,
  guardsTouchedBy,
  isSourceFile,
  outcomeOf,
  parseGuards,
  parseRunReport,
  passedFiles,
  summarize,
} from '../src/lib/mutate-check.ts';

try {
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
} catch {
  // ignore: the priority is a courtesy to the computer, not needed for the check.
}

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const argument = (name) =>
  process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined;

const only = argument('--only');
const since = argument('--changed-since');
const wanted = Number(argument('--workers') ?? process.env.TAB_BAT_MUTATE_WORKERS ?? 2);
if (!Number.isInteger(wanted) || wanted < 1) {
  console.error('--workers (TAB_BAT_MUTATE_WORKERS) needs a whole number from 1 up.');
  process.exit(1);
}
const all = parseGuards(readFileSync('scripts/guards.json', 'utf8'));
let guards = only ? all.filter((g) => g.id === only) : all;
if (guards.length === 0) {
  console.error(only ? `No guard "${only}".` : 'No guards.');
  process.exit(1);
}
/** Paths from git, split at NUL. */
const list = (...args) =>
  git(...args, '-z')
    .split('\0')
    .filter(Boolean);
if (since) {
  const from = git('merge-base', since, 'HEAD').trim();
  const changed = [
    ...list('diff', '--name-only', '--no-renames', from),
    ...list('ls-files', '--others', '--exclude-standard'),
  ];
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
  // The files of the repository with their text: which tests import a changed test helper.
  const files = list('ls-files', '--cached', '--others', '--exclude-standard')
    .filter((path) => isSourceFile(path) && existsSync(path))
    .map((path) => ({ path, source: readFileSync(path, 'utf8') }));
  guards = guardsTouchedBy(guards, changed, before, files);
  console.log(`${guards.length} of ${all.length} guards touched since ${since}.`);
  if (guards.length === 0) process.exit(0);
}

const before = git('status', '--porcelain');

// ---- The workers: copies of this tree --------------------------------------------------

const PREFIX = 'tab-bat-mutate-';
/** Folders of node_modules that Vite and the tools write into: each worker has its own. */
const OWN = new Set(['.vite', '.vite-temp', '.vitest', '.vitest-cache', '.cache']);
/** Packages of other folders, linked as a whole (their tools write nothing the tests read). */
const LINKED = ['server/node_modules', 'website/node_modules'];

/** Whether a process lives (a signal 0 to it). */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** Ends a test run and the processes it started. */
function stop(child) {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // ignore: already gone.
    }
  }
}

/** Removes a link without following it. */
function unlink(path) {
  try {
    if (lstatSync(path).isSymbolicLink()) rmSync(path, { force: true });
  } catch {
    // ignore: not there.
  }
}

/**
 * Removes a worker: first the links to the packages (never what they lead to), then the
 * worktree. Waits a moment and tries again when Windows still holds a file.
 */
function removeWorker(dir) {
  const own = join(dir, 'node_modules');
  if (existsSync(own) && !lstatSync(own).isSymbolicLink()) {
    for (const name of readdirSync(own)) unlink(join(own, name));
  }
  for (const linked of LINKED) unlink(join(dir, linked));
  for (let attempt = 1; ; attempt++) {
    try {
      rmSync(dir, { recursive: true, force: true });
      break;
    } catch (error) {
      if (attempt >= 20) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
  // Its entry in git, now that the folder is gone (`prune` would also take those of others).
  spawnSync('git', ['worktree', 'remove', '--force', dir], { stdio: 'ignore' });
}

/** The worktrees of runs that were stopped: their owner is gone. */
function removeLeftovers() {
  const worktrees = git('worktree', 'list', '--porcelain')
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length));
  for (const dir of worktrees) {
    const root = dirname(dir);
    if (!basename(root).startsWith(PREFIX)) continue;
    if (!existsSync(root)) {
      // Its folder went with another worker of the same run: only its entry in git is left.
      spawnSync('git', ['worktree', 'remove', '--force', dir], { stdio: 'ignore' });
      continue;
    }
    let owner;
    try {
      owner = Number(readFileSync(join(root, 'owner'), 'utf8'));
    } catch {
      // ignore: no owner written; a run that is still starting writes it first.
      continue;
    }
    if (alive(owner)) continue;
    console.log(`Removing a worker left by a stopped run: ${dir}`);
    removeWorker(dir);
    rmSync(root, { recursive: true, force: true });
  }
}

const root = realpathSync.native(mkdtempSync(join(tmpdir(), PREFIX)));
writeFileSync(join(root, 'owner'), String(process.pid));
/** Each worker: its folder, its report file, the baseline of its tests, the run going on. */
const workers = [];
const running = new Set();
let cleaned = false;
function cleanUp() {
  if (cleaned) return;
  cleaned = true;
  for (const child of running) stop(child);
  for (const worker of workers) removeWorker(worker.dir);
  rmSync(root, { recursive: true, force: true });
}
process.on('exit', cleanUp);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));

/** A worker: HEAD, the changes not committed yet, WXT's generated files, the packages. */
function makeWorker(index) {
  const dir = join(root, `w${index}`);
  const worker = { dir, report: join(root, `report-${index}.json`), baseline: new Map() };
  workers.push(worker);
  git('worktree', 'add', '--detach', '--quiet', dir, 'HEAD');
  for (const path of [
    ...list('diff', '--name-only', '--no-renames', 'HEAD'),
    ...list('ls-files', '--others', '--exclude-standard'),
  ]) {
    const target = join(dir, path);
    if (existsSync(path)) {
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(path, target);
    } else {
      rmSync(target, { force: true });
    }
  }
  if (existsSync('.wxt')) cpSync('.wxt', join(dir, '.wxt'), { recursive: true });
  const own = join(dir, 'node_modules');
  mkdirSync(own);
  for (const entry of readdirSync('node_modules', { withFileTypes: true })) {
    if (OWN.has(entry.name)) continue;
    const from = resolve('node_modules', entry.name);
    if (entry.isFile()) copyFileSync(from, join(own, entry.name));
    else symlinkSync(realpathSync(from), join(own, entry.name), 'junction');
  }
  for (const linked of LINKED) {
    if (existsSync(linked)) symlinkSync(resolve(linked), join(dir, linked), 'junction');
  }
  // Vitest's configuration with the real folders of the packages allowed: a package's own
  // setup file (that of @testing-library/svelte) is loaded from there, outside the worker.
  const allowed = ['node_modules', ...LINKED].filter(existsSync).map((path) => realpathSync(path));
  mkdirSync(join(own, '.mutate'));
  writeFileSync(
    join(worker.dir, CONFIG),
    [
      "import { mergeConfig } from 'vitest/config';",
      "import config from '../../vitest.config.ts';",
      `export default mergeConfig(config, { server: { fs: { allow: ${JSON.stringify([dir, ...allowed])} } } });`,
      '',
    ].join('\n'),
  );
  return worker;
}

/** The worker's configuration of Vitest (`makeWorker`), in its own node_modules. */
const CONFIG = 'node_modules/.mutate/vitest.config.mjs';
/** Vitest's workers per test run: the cores shared among the workers (set below). */
let share = 1;
const vitest = (report) => [
  'node_modules/vitest/vitest.mjs',
  'run',
  `--maxWorkers=${share}`,
  `--config=${CONFIG}`,
  '--root=.',
  '--reporter=json',
  `--outputFile=${report}`,
];

/** Runs tests in a worker: the exit code, and what the report says (undefined without one). */
function run(worker, tests) {
  rmSync(worker.report, { force: true });
  return new Promise((done) => {
    const child = spawn(process.execPath, [...vitest(worker.report), ...tests], {
      cwd: worker.dir,
      stdio: 'ignore',
      detached: process.platform !== 'win32',
    });
    running.add(child);
    const timer = setTimeout(() => stop(child), 10 * 60_000);
    const finish = (status) => {
      clearTimeout(timer);
      running.delete(child);
      let text;
      try {
        text = readFileSync(worker.report, 'utf8');
      } catch {
        // No report: the run ended before it wrote one.
      }
      done({ status, text, report: text === undefined ? undefined : parseRunReport(text) });
    };
    child.on('error', () => finish(null));
    child.on('close', (code) => finish(code));
  });
}

// Paths compared without case on Windows: Vitest and Node may spell the drive apart.
const key = (path) => (process.platform === 'win32' ? path.toLowerCase() : path);

/** Whether a guard's tests pass in a worker without a change; run alone when not known yet. */
async function passesWithout(worker, guard) {
  const tests = guard.tests.join(' ');
  if (!worker.baseline.has(tests)) {
    console.log(`Without a change (${basename(worker.dir)}): ${tests}`);
    const { status } = await run(worker, guard.tests);
    worker.baseline.set(tests, status === 0);
    if (status !== 0) console.log(`Tests fail without any change: ${tests}`);
  }
  return worker.baseline.get(tests);
}

/** Tries one guard in a worker: its line changed, its tests run, the file put back. */
async function tryGuard(worker, guard) {
  if (!(await passesWithout(worker, guard))) {
    return { outcome: 'broken', detail: 'its tests fail without the mutation' };
  }
  const file = join(worker.dir, guard.file);
  const original = readFileSync(file);
  const mutated = applyMutation(original.toString('utf8'), guard);
  if (!mutated.ok) return { outcome: 'broken', detail: mutated.problem };
  writeWithRetry(file, mutated.source);
  try {
    const result = await run(worker, guard.tests);
    return outcomeOf(result.status, result.report);
  } finally {
    writeWithRetry(file, original);
  }
}

// Windows may hold a file a moment after it was written (a virus scanner, the indexer): a
// failed write is tried again for a few seconds.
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

const results = new Array(guards.length);
const started = Date.now();
removeLeftovers();
const count = Math.min(wanted, guards.length);
// Each worker's test runs share the cores with the others': none counts on all of them.
share = Math.max(1, Math.floor(availableParallelism() / count));
for (let i = 1; i <= count; i++) makeWorker(i);
console.log(`${count} worker(s) in ${root} (${Math.round((Date.now() - started) / 1000)} s)`);

// The tests pass without the mutation, else "fails" would say nothing. First all of them in
// one run per worker (Vitest runs each file on its own, so a file passes there as it would
// alone), the workers sharing the cores; the test files of a guard that did not all pass
// there are run again alone, so that a busy run does not count against a guard.
const allTests = [...new Set(guards.flatMap((g) => g.tests))];
console.log(`Without a change: ${allTests.length} test files at once in each worker`);
await Promise.all(
  workers.map(async (worker) => {
    const { text } = await run(worker, allTests);
    const passed = new Set([...(text === undefined ? [] : passedFiles(text))].map(key));
    const slash = (path) => key(resolve(worker.dir, path).replaceAll('\\', '/'));
    for (const guard of guards) {
      if (guard.tests.every((test) => passed.has(slash(test))))
        worker.baseline.set(guard.tests.join(' '), true);
    }
  }),
);

console.log(`Without a change: done (${Math.round((Date.now() - started) / 1000)} s)`);
let next = 0;
await Promise.all(
  workers.map(async (worker) => {
    while (next < guards.length) {
      const at = next++;
      const guard = guards[at];
      const stamp = Date.now();
      const { outcome, detail } = await tryGuard(worker, guard);
      results[at] = { id: guard.id, outcome, detail };
      console.log(
        `${outcome === 'caught' ? 'caught  ' : outcome === 'survived' ? 'SURVIVED' : 'BROKEN  '} ${guard.id} (${Math.round((Date.now() - stamp) / 1000)} s)${detail ? `: ${detail}` : ''}`,
      );
    }
  }),
);
console.log(`\nTook ${Math.round((Date.now() - started) / 1000)} s.`);

cleanUp();
const left = git('worktree', 'list', '--porcelain')
  .split('\n')
  .filter((line) => line.startsWith('worktree ') && line.includes(basename(root)));
if (left.length > 0) {
  console.error(`Workers were not removed:\n${left.join('\n')}`);
  process.exit(1);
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
