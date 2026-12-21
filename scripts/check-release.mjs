// The checks of a release (docs/RELEASING.md, step 1) in one command, as fast as they go
// without starving each other:
//
//   1. checks      tsc, svelte-check, ESLint, Prettier, knip, the pitfalls, the server's
//                  type check and tests, the website (when `npm ci` ran in website/): all at
//                  once, each mostly on one core
//   2. coverage    the unit tests with the coverage floors (the only unit test run), then the
//                  coverage of the changed files; on a release or hotfix branch a baseline
//                  whose numbers rose fails too (--strict-baseline)
//   3. mutation    the mutation spot check, every guard (in copies of the tree, as many at
//                  once as TAB_BAT_MUTATE_WORKERS says, 2 by default: scripts/mutate.mjs)
//   4. browser     the browser tests, several files at once (scripts/test-browser.mjs)
//
// Each check writes its output to .stats/checks/<name>.log; at the end one table with the
// result and time of each. Exits with 1 when one failed; the phases after a failure still run,
// so that one run shows everything that fails.
//
// The targeted checks (`npm run check:changed -- --since <ref>`) are for each change: the
// same phases, but only what the changes since where this branch left <ref> can have broken
// (also changes not committed yet; the rules are in src/lib/changed-checks.ts): the quick
// checks all, the unit tests that import a changed file (with the coverage of the changed
// files), the server and the website when they changed, the guards the change touched, and
// some browser tests. Before each review with Fable and at the release, the full checks.
//
//   npm run check:release                           everything
//   npm run check:release -- --base <ref>           coverage of the changes since <ref> (main)
//   npm run check:release -- --skip mutation,browser   leave out phases
//   npm run check:changed -- --since <ref>          the targeted checks for the changes since <ref>
//   npm run check:changed -- --since <ref> --allow-empty   also when nothing changed
//   … --plan                                        only say what would run, run nothing
//
// What a check itself left open (a line "NOT CHECKED: …" in its output) is said again under
// the table, so that "passed" never stands for more than what ran.
//
// It runs at below-normal priority, and so does every check it starts (they inherit it), so
// that the computer stays usable meanwhile.
import { execFileSync, spawn } from 'node:child_process';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import {
  browserTestPlan,
  removedTexts,
  needsServer,
  needsWebsite,
  unitTestPlan,
} from '../src/lib/changed-checks.ts';
import { inScope, parseBaseline } from '../src/lib/coverage-check.ts';

try {
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
} catch {
  // ignore: the priority is a courtesy to the computer, not needed for the checks.
}

const LOGS = '.stats/checks';
const PHASES = ['checks', 'coverage', 'mutation', 'browser'];
/** The coverage of a run of only some tests; `coverage/` is always a full run's (stats.mjs reads it). */
const PARTIAL_COVERAGE = '.stats/coverage-changed';

function argument(name) {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
}
const targeted = process.argv.includes('--changed');
const since = argument('--since');
if (targeted && since === undefined) {
  console.error(
    '--changed needs --since <ref>: the branch this one was made from (release/<version>, main).',
  );
  process.exit(1);
}
const base = since ?? argument('--base') ?? 'main';
// The base goes into a command line: a ref name, a commit or a relative ref, nothing else.
if (!/^[\w./~^@-]+$/.test(base)) {
  console.error(`"${base}" is not a ref.`);
  process.exit(1);
}
const skip = new Set((argument('--skip') ?? '').split(',').filter(Boolean));
for (const phase of skip) {
  if (!PHASES.includes(phase)) {
    console.error(`No phase "${phase}"; the phases are ${PHASES.join(', ')}.`);
    process.exit(1);
  }
}
const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
  encoding: 'utf8',
}).trim();
// The targeted checks are strict on any branch: the numbers of an issue branch go into a release
// branch, where CI fails for a baseline left behind.
const strict = targeted || /^(release|hotfix)\//.test(branch) ? ' --strict-baseline' : '';
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
/** Where this branch left the base, and the files changed since, also those not committed yet. */
const from = git('merge-base', base, 'HEAD').trim();
const changed = [
  ...new Set([
    ...git('diff', '--name-only', '--no-renames', from).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ]),
]
  .map((path) => path.trim())
  .filter(Boolean)
  .sort();
/** The website's checks: run when its packages are there, a failure when they are needed and not. */
const website = existsSync('website/node_modules')
  ? [{ name: 'website', command: 'npm run verify && npm run glossary:check', cwd: 'website' }]
  : needsWebsite(changed)
    ? [
        {
          name: 'website',
          missing: 'something the website reads changed: run `npm ci` in website/',
        },
      ]
    : [];
/** Below Windows' cap on a command line: a longer list of tests runs all of them instead. */
const MAX_COMMAND = 30_000;

/**
 * The checks of each phase: a name (also of its log) and a command, in a folder; or `steps`,
 * run one after another until one fails: a command line for the shell, or the arguments of a
 * program started without one (no shell to quote for; Windows still caps a command line at
 * 32,767 characters, see `MAX_COMMAND`). Or `missing`: what it needs to run, a failure.
 */
const full = {
  checks: [
    { name: 'tsc', command: 'npx tsc --noEmit -p .' },
    { name: 'svelte-check', command: 'npm run check' },
    { name: 'lint', command: 'npm run lint' },
    { name: 'format', command: 'npm run format:check' },
    { name: 'knip', command: 'npm run knip' },
    { name: 'pitfalls', command: 'npm run check:pitfalls' },
    { name: 'server-check', command: 'npm run check', cwd: 'server' },
    { name: 'server-test', command: 'npm test', cwd: 'server' },
    ...website,
  ],
  coverage: [
    {
      name: 'coverage',
      command: `npm run coverage && node scripts/check-coverage.mjs --base ${base}${strict}`,
    },
  ],
  mutation: [{ name: 'mutation', command: 'npm run mutate -- --report .stats/mutate.json' }],
  browser: [{ name: 'browser', command: 'npm run test:browser' }],
};

/** Checks left out, with why. */
const left = [];
if (website.length === 0 && !targeted)
  left.push(['website', 'nothing it reads changed, and no packages (`npm ci` in website/)']);
/** What the checks that ran did not look at, said under the table. */
const open = [];
const plan = targeted ? targetedPlan() : full;

/** The plan of the targeted checks: what the changes since `base` need. */
function targetedPlan() {
  console.log(`${changed.length} file(s) changed since ${base} (${from.slice(0, 8)}).`);
  if (changed.length === 0 && !process.argv.includes('--allow-empty')) {
    // Nothing to select from: a wrong ref (the branch itself, one already merged in) would
    // otherwise pass with almost nothing run.
    console.error(
      `\nNOTHING CHANGED since ${base}: is it the branch this one was made from? Run with --allow-empty to check anyway.`,
    );
    process.exit(1);
  }
  const ahead = Number(git('rev-list', '--count', `HEAD..${base}`));
  if (ahead > 0)
    open.push(
      `together with ${ahead} commit(s) on ${base} that this branch does not have (merge it in first)`,
    );
  // The texts the changes removed or rewrote: tests that check them by their words.
  const texts = removedTexts(
    git(
      'diff',
      '--unified=0',
      '--no-color',
      '--no-ext-diff',
      '--no-renames',
      from,
      '--',
      'src/lib/i18n/messages/',
    ),
  );
  if (texts.length > 0) console.log(`${texts.length} text(s) of the interface changed.`);

  const checks = full.checks.filter(
    (c) => !['server-check', 'server-test', 'website'].includes(c.name),
  );
  if (needsServer(changed)) checks.push(...full.checks.filter((c) => c.name.startsWith('server-')));
  else left.push(['server', 'nothing it reads changed']);
  if (!needsWebsite(changed)) left.push(['website', 'nothing it reads changed']);
  else checks.push(...website);

  const testFiles = git('ls-files', '--', 'src/**/*.test.ts', 'eslint-rules/**/*.test.js')
    .split('\n')
    .filter(Boolean)
    .map((path) => ({ path, source: readFileSync(path, 'utf8') }));
  const unit = unitTestPlan(changed, testFiles, existsSync, texts);
  let coverage = [];
  if (unit.all) {
    console.log(`Unit tests: all, ${unit.why}.`);
    coverage = full.coverage;
  } else if (unit.related.length + unit.tests.length === 0) {
    left.push(['coverage', 'no code or tests changed']);
  } else {
    // The coverage of the changed files: every test that imports them runs. With them the files
    // of the baseline, whose numbers a test can raise without a change to the file: these come
    // from the tests that happened to run, so they show a rise, never that there was none
    // (check-coverage.mjs says which are open). The floors per folder are left out
    // (vitest.config.ts).
    const measured = [
      ...new Set([
        ...changed,
        ...(unit.related.length > 0 && existsSync('coverage-baseline.json')
          ? Object.keys(parseBaseline(JSON.parse(readFileSync('coverage-baseline.json', 'utf8'))))
          : []),
      ]),
    ].filter((path) => inScope(path) && !path.startsWith('server/') && existsSync(path));
    const length = [
      ...measured.map((path) => `--coverage.include=${path}`),
      ...unit.related,
      ...unit.tests,
    ].join(' ').length;
    console.log(
      `Unit tests: those importing ${unit.related.length} changed file(s), and ${unit.tests.length} test file(s) that read files, check changed texts or name a changed file.`,
    );
    if (length > MAX_COMMAND) {
      console.log('Unit tests: all instead, the list is too long for one command line.');
      coverage = full.coverage;
    } else
      coverage = [
        {
          name: 'coverage',
          // Vitest writes a report only when it measures: none of an earlier run may stand there.
          fresh: PARTIAL_COVERAGE,
          steps: [
            [
              process.execPath,
              'node_modules/vitest/vitest.mjs',
              'related',
              '--run',
              '--passWithNoTests',
              ...(measured.length > 0
                ? [
                    '--coverage',
                    `--coverage.reportsDirectory=${PARTIAL_COVERAGE}`,
                    ...measured.map((path) => `--coverage.include=${path}`),
                  ]
                : []),
              ...unit.related,
              ...unit.tests,
            ],
            `node scripts/check-coverage.mjs --base ${base} --only-changed${strict} --report ${PARTIAL_COVERAGE}/coverage-final.json`,
          ],
        },
      ];
  }

  const browserFiles = readdirSync('tests/browser')
    .filter((f) => f.endsWith('.test.mjs'))
    .map((f) => `tests/browser/${f}`);
  const browser = browserTestPlan(
    changed,
    browserFiles.map((path) => ({ path, source: readFileSync(path, 'utf8') })),
    texts,
  );
  let browserChecks = [];
  if (browser.all) {
    console.log(`Browser tests: all, ${[...browser.files.values()][0] ?? ''}.`);
    browserChecks = full.browser;
  } else if (browser.files.size === 0) {
    left.push(['browser', 'nothing the extension is built from changed']);
  } else {
    console.log(`Browser tests: ${browser.files.size} of ${browserFiles.length} files`);
    for (const [file, why] of browser.files) console.log(`  ${file}: ${why}`);
    if (browser.files.size < browserFiles.length)
      open.push(
        `${browserFiles.length - browser.files.size} of ${browserFiles.length} browser test files`,
      );
    browserChecks = [
      {
        name: 'browser',
        steps: [[process.execPath, 'scripts/test-browser.mjs', ...browser.files.keys()]],
      },
    ];
  }

  return {
    checks,
    coverage,
    mutation: [{ name: 'mutation', command: `npm run mutate -- --changed-since ${base}` }],
    browser: browserChecks,
  };
}

if (process.argv.includes('--plan')) {
  for (const phase of PHASES) {
    for (const { name, command, steps = [command], missing } of skip.has(phase) ? [] : plan[phase])
      for (const step of missing ? [`FAILS: ${missing}`] : steps)
        console.log(`${phase}/${name}: ${Array.isArray(step) ? step.join(' ') : step}`);
  }
  for (const [name, why] of left) console.log(`${name}: left out, ${why}`);
  for (const what of open) console.log(`NOT CHECKED: ${what}`);
  console.log('\nNOTHING RUN: only the plan (--plan).');
  process.exit(0);
}

mkdirSync(LOGS, { recursive: true });

/** Runs one step of a check with its output into `out`: its exit code. */
function step(command, cwd, out) {
  return new Promise((done) => {
    // A fixed command line of this script, never text from outside: the shell finds npm
    // and npx (`.cmd` files on Windows) and runs `&&`. A list of arguments (files and refs
    // from git) starts its program without a shell.
    const options = { cwd, stdio: ['ignore', 'pipe', 'pipe'] };
    const child =
      typeof command === 'string'
        ? spawn(command, { ...options, shell: true })
        : spawn(command[0], command.slice(1), options);
    child.stdout.pipe(out, { end: false });
    child.stderr.pipe(out, { end: false });
    // An error that ends the start is followed by `close`: said once.
    let finished = false;
    const finish = (code) => {
      if (finished) return;
      finished = true;
      done(code);
    };
    child.on('error', () => finish(1));
    child.on('close', finish);
  });
}

/** Runs one check with its output into its log: whether it passed, and how long it took. */
async function run({ name, command, steps = [command], cwd = '.', fresh, missing }) {
  const log = join(LOGS, `${name}.log`);
  const started = Date.now();
  if (missing) {
    writeFileSync(log, `${missing}\n`);
    console.log(`FAILED  ${name}: ${missing}`);
    return { name, passed: false, seconds: 0, log };
  }
  if (fresh) rmSync(fresh, { recursive: true, force: true });
  const out = createWriteStream(log);
  let code = 0;
  for (const command of steps) {
    code = await step(command, cwd, out);
    if (code !== 0) break;
  }
  await new Promise((done) => out.end(done));
  for (const [, what] of readFileSync(log, 'utf8').matchAll(/^NOT CHECKED: (.+)$/gm))
    open.push(what);
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`${code === 0 ? 'passed' : 'FAILED'}  ${name} (${seconds} s)`);
  return { name, passed: code === 0, seconds, log };
}

const results = [];
const started = Date.now();
for (const phase of PHASES) {
  if (skip.has(phase) || plan[phase].length === 0) continue;
  const phaseStarted = Date.now();
  console.log(`\n# ${phase}: ${plan[phase].map((c) => c.name).join(', ')}`);
  results.push(...(await Promise.all(plan[phase].map(run))));
  console.log(`# ${phase} took ${Math.round((Date.now() - phaseStarted) / 1000)} s`);
}

const width = Math.max('Check'.length, ...results.map((r) => r.name.length));
console.log(`\n${'Check'.padEnd(width + 2)}Result  Time    Log`);
for (const r of results) {
  console.log(
    `${r.name.padEnd(width + 2)}${(r.passed ? 'passed' : 'FAILED').padEnd(8)}${`${r.seconds} s`.padEnd(8)}${r.log}`,
  );
}
for (const [name, why] of left) console.log(`${name}: left out, ${why}`);
for (const phase of skip) console.log(`${phase}: left out (--skip)`);
for (const what of open) console.log(`NOT CHECKED: ${what}`);
if (targeted)
  console.log(
    'The targeted checks; before a review with Fable and a release: npm run check:release.',
  );
console.log(`\nAll checks took ${Math.round((Date.now() - started) / 1000)} s.`);
process.exit(results.every((r) => r.passed) ? 0 : 1);
