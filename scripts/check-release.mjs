// The checks of a release (docs/RELEASING.md, step 1) in one command, as fast as they go
// without starving each other:
//
//   1. checks      tsc, svelte-check, ESLint, Prettier, knip, the pitfalls, the server's
//                  type check and tests, the website (when `npm ci` ran in website/): all at
//                  once, each mostly on one core
//   2. coverage    the unit tests with the coverage floors (the only unit test run), then the
//                  coverage of the changed files; on a release or hotfix branch a baseline
//                  whose numbers rose fails too (--strict-baseline)
//   3. mutation    the mutation spot check, every guard (it changes files in place, so
//                  nothing else runs meanwhile)
//   4. browser     the browser tests, several files at once (scripts/test-browser.mjs)
//
// Each check writes its output to .stats/checks/<name>.log; at the end one table with the
// result and time of each. Exits with 1 when one failed; the phases after a failure still run,
// so that one run shows everything that fails.
//
//   npm run check:release                           everything
//   npm run check:release -- --base <ref>           coverage of the changes since <ref> (main)
//   npm run check:release -- --skip mutation,browser   leave out phases
import { execFileSync, spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const LOGS = '.stats/checks';
const PHASES = ['checks', 'coverage', 'mutation', 'browser'];

function argument(name) {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
}
const base = argument('--base') ?? 'main';
// The base goes into a command line: a ref name, a commit or a relative ref, nothing else.
if (!/^[\w./~^@-]+$/.test(base)) {
  console.error(`--base "${base}" is not a ref.`);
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
const strict = /^(release|hotfix)\//.test(branch) ? ' --strict-baseline' : '';
const website = existsSync('website/node_modules');

/** The checks of each phase: a name (also of its log) and a command, in a folder. */
const plan = {
  checks: [
    { name: 'tsc', command: 'npx tsc --noEmit -p .' },
    { name: 'svelte-check', command: 'npm run check' },
    { name: 'lint', command: 'npm run lint' },
    { name: 'format', command: 'npm run format:check' },
    { name: 'knip', command: 'npm run knip' },
    { name: 'pitfalls', command: 'npm run check:pitfalls' },
    { name: 'server-check', command: 'npm run check', cwd: 'server' },
    { name: 'server-test', command: 'npm test', cwd: 'server' },
    ...(website
      ? [
          {
            name: 'website',
            command: 'npm run verify && npm run glossary:check',
            cwd: 'website',
          },
        ]
      : []),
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

mkdirSync(LOGS, { recursive: true });

/** Runs one check with its output into its log: whether it passed, and how long it took. */
function run({ name, command, cwd = '.' }) {
  const log = join(LOGS, `${name}.log`);
  const started = Date.now();
  return new Promise((done) => {
    const out = createWriteStream(log);
    // A fixed command line of this script, never text from outside: the shell finds npm
    // and npx (`.cmd` files on Windows) and runs `&&`.
    const child = spawn(command, { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(out, { end: false });
    child.stderr.pipe(out, { end: false });
    // An error that ends the start is followed by `close`: said once.
    let finished = false;
    const finish = (code) => {
      if (finished) return;
      finished = true;
      out.end();
      const seconds = Math.round((Date.now() - started) / 1000);
      console.log(`${code === 0 ? 'passed' : 'FAILED'}  ${name} (${seconds} s)`);
      done({ name, passed: code === 0, seconds, log });
    };
    child.on('error', () => finish(1));
    child.on('close', finish);
  });
}

const results = [];
const started = Date.now();
for (const phase of PHASES) {
  if (skip.has(phase)) continue;
  const phaseStarted = Date.now();
  console.log(`\n# ${phase}: ${plan[phase].map((c) => c.name).join(', ')}`);
  results.push(...(await Promise.all(plan[phase].map(run))));
  console.log(`# ${phase} took ${Math.round((Date.now() - phaseStarted) / 1000)} s`);
}

const width = Math.max(...results.map((r) => r.name.length));
console.log(`\n${'Check'.padEnd(width + 2)}Result  Time    Log`);
for (const r of results) {
  console.log(
    `${r.name.padEnd(width + 2)}${(r.passed ? 'passed' : 'FAILED').padEnd(8)}${`${r.seconds} s`.padEnd(8)}${r.log}`,
  );
}
if (!website) console.log('website   skipped: run `npm ci` in website/ to check it as well');
for (const phase of skip) console.log(`${phase}: left out (--skip)`);
console.log(`\nAll checks took ${Math.round((Date.now() - started) / 1000)} s.`);
process.exit(results.every((r) => r.passed) ? 0 : 1);
