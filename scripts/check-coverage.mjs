// Checks the coverage of new and changed files (CONTRIBUTING.md, "Tests"): each one has at
// least 90 % of its lines and 80 % of its branches covered; a changed file below that keeps
// its numbers in coverage-baseline.json and covers the lines the change adds or alters.
// Reads what `npm run coverage` (and `npm test` in server/) wrote; run those first.
//
//   node scripts/check-coverage.mjs                       changes since the branch left main
//   node scripts/check-coverage.mjs --base <ref>          changes since <ref>
//   node scripts/check-coverage.mjs --update-baseline     write the baseline anew, then check
//
// The baseline never falls: --update-baseline takes risen numbers, drops files that reached
// the mark and adds files below it, but keeps the old number where one fell. A file of the
// baseline that no report has (and that is still there) is a problem, not passed over.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  coverageProblems,
  fromIstanbul,
  fromLcov,
  nextBaseline,
  parseBaseline,
  parseDiff,
} from '../src/lib/coverage-check.ts';

const BASELINE = 'coverage-baseline.json';
const CLIENT_REPORT = 'coverage/coverage-final.json';
const SERVER_REPORT = 'server/coverage/lcov.info';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 }).trim();

function argument(name) {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

const root = git('rev-parse', '--show-toplevel');
process.chdir(root);

if (!existsSync(CLIENT_REPORT)) {
  console.error(`${CLIENT_REPORT} is missing: run npm run coverage first.`);
  process.exit(1);
}
const coverage = fromIstanbul(JSON.parse(readFileSync(CLIENT_REPORT, 'utf8')), root);
// Without the server's report its files have no numbers: those of the baseline are then
// reported below as not measured, and --update-baseline keeps their entries.
if (existsSync(SERVER_REPORT)) {
  for (const [path, file] of fromLcov(readFileSync(SERVER_REPORT, 'utf8'), 'server/'))
    coverage.set(path, file);
} else {
  console.log(`${SERVER_REPORT} is missing: run npm test in server/ first.`);
}

const oldBaseline = existsSync(BASELINE)
  ? parseBaseline(JSON.parse(readFileSync(BASELINE, 'utf8')))
  : {};
let baseline = oldBaseline;
if (process.argv.includes('--update-baseline')) {
  baseline = nextBaseline(coverage, oldBaseline, existsSync);
  writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`${BASELINE} written: ${Object.keys(baseline).length} files below the mark.`);
}

// The diff from where this branch left the base to the working tree, so that changes not
// committed yet count too. Without a base (a first push), only the baseline is checked.
const base = argument('--base') ?? 'main';
let changes = new Map();
if (base) {
  const from = git('merge-base', base, 'HEAD');
  changes = parseDiff(git('diff', '--unified=0', '--no-color', '--no-ext-diff', from));
}

const problems = coverageProblems(coverage, changes, baseline, existsSync);
const risen = Object.keys(baseline).filter((path) => {
  const file = coverage.get(path);
  const before = baseline[path];
  return file && (file.lines > before.lines || file.branches > before.branches);
});
if (risen.length > 0 && problems.length === 0) {
  console.log(
    `Coverage rose in ${risen.length} file(s) below the mark: run with --update-baseline and commit ${BASELINE}.`,
  );
}
if (problems.length > 0) {
  console.error('Coverage of new and changed files (CONTRIBUTING.md, "Tests"):');
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log(
  base
    ? `Coverage of ${changes.size} changed file(s) since ${base} is fine.`
    : `Coverage is fine (no base: only the baseline checked).`,
);
