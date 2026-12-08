// Puts the statistics of released versions into docs/stats/history.json, from their tags,
// for the releases made before the statistics existed (or to count one again). Each tag is
// checked out into a temporary worktree outside this checkout, its checks run there as the
// release would have run them, and scripts/stats.mjs of this checkout counts it into this
// checkout's history. The worktree is removed afterwards; this checkout is not touched
// except for the history (and, with --readme, the README's line).
//
//   node scripts/stats-backfill.mjs v1.0.0 v1.1.0
//   node scripts/stats-backfill.mjs v1.1.0 --browser --readme
//
//   --browser   also the browser tests (minutes; the test browsers of .browsers/ here)
//   --mutate    also the mutation check, with this checkout's scripts/mutate.mjs on the tag's
//               guards and tests (it writes the report the tags' own version cannot)
//   --readme    the README's line of key numbers from the last tag given
//
// What a tag cannot give stays missing in its entry: the browser tests without --browser,
// the guards caught without --mutate, and every report whose check failed to run there. A
// failing test is counted as failed, not left out.
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, rmdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tagVersion } from '../src/lib/release-notes.ts';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const tags = args.filter((arg) => !arg.startsWith('--'));
const browser = args.includes('--browser');
const readme = args.includes('--readme');
const mutate = args.includes('--mutate');
if (tags.length === 0) {
  console.error('Name the tags: node scripts/stats-backfill.mjs v1.0.0 v1.1.0');
  process.exit(1);
}
// Before anything else: a tag names a folder that is removed, and goes to git.
const wrong = tags.filter((tag) => tagVersion(tag) === undefined);
if (wrong.length > 0) {
  console.error(`Not a release tag (v1.2.3): ${wrong.join(', ')}`);
  process.exit(1);
}

/** Runs a command; a failing one is reported and the next goes on (its report is missing). */
function run(command, cwd) {
  console.log(`\n> ${command}  (in ${cwd})`);
  try {
    execSync(command, { cwd, stdio: 'inherit' });
  } catch {
    // ignore: the report this command should write stays missing, which stats.mjs records.
    console.log(`  failed: ${command}`);
  }
}

/**
 * Removes the link to the test browsers from a worktree; whether it is gone. While it is
 * there, nothing removes the worktree, so that no removal reaches into the test browsers.
 */
function unlinkBrowsers(tree) {
  const link = path.join(tree, '.browsers');
  try {
    if (lstatSync(link).isSymbolicLink()) rmdirSync(link);
  } catch {
    // ignore: no link (no --browser); existsSync decides.
  }
  if (!existsSync(link)) return true;
  console.error(`${link} is still there: remove it, then the worktree ${tree}, by hand.`);
  return false;
}

for (const [index, tag] of tags.entries()) {
  const tree = path.join(tmpdir(), `tab-bat-stats-${tag}`);
  if (!unlinkBrowsers(tree)) process.exit(1);
  rmSync(tree, { recursive: true, force: true });
  execFileSync('git', ['worktree', 'prune'], { cwd: here });
  execFileSync('git', ['worktree', 'add', '--detach', tree, tag], { cwd: here, stdio: 'inherit' });
  try {
    run('npm ci --no-audit --no-fund', tree);
    run(
      'node node_modules/vitest/vitest.mjs run --coverage --reporter=default --reporter=json --outputFile.json=.stats/vitest.json',
      tree,
    );
    if (existsSync(path.join(tree, 'server/package.json'))) {
      run('npm ci --no-audit --no-fund', path.join(tree, 'server'));
      mkdirSync(path.join(tree, 'server/coverage'), { recursive: true });
      run(
        'node --test --experimental-test-coverage --test-coverage-include="src/**" ' +
          '--test-reporter=spec --test-reporter-destination=stdout ' +
          '--test-reporter=lcov --test-reporter-destination=coverage/lcov.info ' +
          '--test-reporter=junit --test-reporter-destination=coverage/junit.xml "test/**/*.test.ts"',
        path.join(tree, 'server'),
      );
    }
    run('npx wxt build -b chrome', tree);
    run('npx wxt build -b firefox', tree);
    if (browser) {
      const browsers = path.join(here, '.browsers');
      if (existsSync(browsers)) symlinkSync(browsers, path.join(tree, '.browsers'), 'junction');
      mkdirSync(path.join(tree, '.stats'), { recursive: true });
      run(
        'node --test --test-concurrency=1 --test-reporter=spec --test-reporter-destination=stdout ' +
          '--test-reporter=junit --test-reporter-destination=.stats/browser-tests.xml "tests/browser/*.test.mjs"',
        tree,
      );
    }
    if (mutate) {
      run(`node "${path.join(here, 'scripts/mutate.mjs')}" --report .stats/mutate.json`, tree);
    }
    const last = index === tags.length - 1;
    execFileSync(
      process.execPath,
      [
        path.join(here, 'scripts/stats.mjs'),
        '--root',
        tree,
        '--history',
        path.join(here, 'docs/stats/history.json'),
        ...(readme && last ? ['--readme', path.join(here, 'README.md')] : []),
      ],
      { cwd: here, stdio: 'inherit' },
    );
  } finally {
    if (unlinkBrowsers(tree)) {
      execFileSync('git', ['worktree', 'remove', '--force', tree], { cwd: here, stdio: 'inherit' });
    }
  }
}
