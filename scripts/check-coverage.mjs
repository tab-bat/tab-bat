// Checks the coverage of new and changed files (CONTRIBUTING.md, "Tests"): each one has at
// least 90 % of its lines and 80 % of its branches covered; a changed file below that keeps
// its numbers in coverage-baseline.json and covers the lines the change adds or alters.
// Reads what `npm run coverage` (and `npm test` in server/) wrote; run those first.
//
//   node scripts/check-coverage.mjs                       changes since the branch left main
//   node scripts/check-coverage.mjs --base <ref>          changes since <ref>
//   node scripts/check-coverage.mjs --update-baseline     write the baseline anew, then check
//   node scripts/check-coverage.mjs --strict-baseline     also fail when the baseline is behind
//   node scripts/check-coverage.mjs --only-changed        after a run of only some tests (the
//                                                         targeted checks): judges the changed
//                                                         files and their baseline entries only
//
// On a release or hotfix branch (CI and `npm run check:release` pass --strict-baseline) a
// baseline whose numbers rose by more than BASELINE_SLACK fails the check, so that it does
// not fall behind until the release; a smaller rise may be the difference between Windows
// and Linux, which a baseline written on the other system cannot take away.
//
// The baseline never falls: --update-baseline takes risen numbers, drops files that reached
// the mark and adds files below it, but keeps the old number where one fell. A file of the
// baseline that no report has (and that is still there) is a problem, not passed over.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  BASELINE_SLACK,
  baselineOfChanges,
  coverageProblems,
  fromIstanbul,
  fromLcov,
  nextBaseline,
  parseBaseline,
  parseDiff,
  risenFiles,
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

const onlyChanged = process.argv.includes('--only-changed');
// After a run of only some tests without coverage (no changed file had any to measure), no
// report: a changed file in scope is then reported below as not measured.
if (!existsSync(CLIENT_REPORT) && !onlyChanged) {
  console.error(`${CLIENT_REPORT} is missing: run npm run coverage first.`);
  process.exit(1);
}
const coverage = existsSync(CLIENT_REPORT)
  ? fromIstanbul(JSON.parse(readFileSync(CLIENT_REPORT, 'utf8')), root)
  : new Map();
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
if (onlyChanged && process.argv.includes('--update-baseline')) {
  // A run of only some tests has numbers for some files: the baseline would lose the others.
  console.error('--update-baseline needs the full run (npm run coverage), not --only-changed.');
  process.exit(1);
}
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

// After a run of only some tests, the numbers of the files no change touched say nothing.
if (onlyChanged) baseline = baselineOfChanges(baseline, changes);
const problems = coverageProblems(coverage, changes, baseline, existsSync);
const risen = risenFiles(coverage, baseline);
if (process.argv.includes('--strict-baseline')) {
  for (const path of risenFiles(coverage, baseline, BASELINE_SLACK)) {
    problems.push(
      `${path}: coverage rose above ${BASELINE} by more than ${BASELINE_SLACK} point(s); run with --update-baseline and commit it`,
    );
  }
}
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
