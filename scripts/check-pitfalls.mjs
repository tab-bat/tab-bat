// Checks docs/PITFALLS.md: a line that ends in `(test: path, "name")` names files that exist
// and tests that are in them (a renamed or removed test is a problem), and a line added or
// changed after the cut-off commit must have one (the older lines are being filled in as
// their tests are found). Runs in CI and by hand:
//
//   npm run check:pitfalls
//
// Needs the history back to the cut-off commit (in CI: `fetch-depth: 0`).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { addedLines, pitfallProblems } from '../src/lib/pitfalls-check.ts';

/** The commit the rule starts after: lines added or changed since need a test. */
// The first public commit ("Tab-Bat 1.0.0"): the history before it was squashed into it.
const CUT_OFF = '87bedbb';
const FILE = 'docs/PITFALLS.md';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 });

let diff;
try {
  // The cut-off against the working tree: committed and not yet committed changes.
  diff = git('diff', '-U0', '--no-color', CUT_OFF, '--', FILE);
} catch {
  console.error(`Cannot compare with ${CUT_OFF}: is the history complete (fetch-depth: 0)?`);
  process.exit(1);
}

const lines = readFileSync(FILE, 'utf8').split('\n');
/** The text of a file, or undefined when there is no such file. */
const read = (path) =>
  existsSync(path) && statSync(path).isFile() ? readFileSync(path, 'utf8') : undefined;
const problems = pitfallProblems(lines, addedLines(diff), read);
for (const problem of problems) console.log(`${FILE}: ${problem}`);
if (problems.length > 0) {
  console.log(
    `\n${problems.length} problems: every new line names the test that holds it, and the test is there.`,
  );
  process.exit(1);
}
const named = lines.filter((line) => line.startsWith('- ') && /\(test: /.test(line)).length;
console.log(`${FILE}: ${named} lines name their test and it is there, new lines have one.`);
