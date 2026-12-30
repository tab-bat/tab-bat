// The browser tests (`npm run test:browser`): builds Chrome and Firefox (also the "everyday"
// builds that the files in EVERYDAY need, when they run), then runs tests/browser/*.test.mjs
// headless, several files at once. Each file starts its own test browsers with their own
// profiles in fresh temp folders, its page servers on free ports, and copies the builds
// before it uses them; no file builds while others run (TAB_BAT_NO_BUILD). The files that
// measure time against a budget say `// test-browser: alone` and run alone afterwards, so
// that the others' load does not count against it (src/lib/browser-tests.test.ts holds them
// to it). One JUnit report for all of them, `.stats/browser-tests.xml`, for
// scripts/stats.mjs.
//
//   npm run test:browser                          every file, CONCURRENCY at once
//   npm run test:browser -- --concurrency 1       one after another (CI: the default there)
//   npm run test:browser -- --no-build            against the builds in .output/
//   npm run test:browser -- tests/browser/undo.test.mjs   only these files
//   npm run test:browser -- --shard 1/2           the first of two parts of about the same
//                                                 time (CI runs them in two jobs); its report
//                                                 is .stats/browser-tests.part-1-of-2.xml
//   npm run test:browser -- --shard 1/2 --list    only says which files would run
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import {
  expectedSeconds,
  groupFiles,
  mergeJunit,
  reportName,
  shardFiles,
  shardFrom,
} from '../src/lib/browser-tests.ts';

/**
 * Files at once, chosen by measurement on an 8-core Windows machine: one after another 930 s,
 * four at once 415 s, six 380 s (too little more for the load). CI's shared 4-core runners
 * stay at one, as before.
 */
const CONCURRENCY = 4;

const args = process.argv.slice(2);
const at = args.indexOf('--concurrency');
const onCi = Boolean(process.env.CI) && process.env.CI !== 'false';
const concurrency = at >= 0 ? Number(args[at + 1]) : onCi ? 1 : CONCURRENCY;
if (!Number.isInteger(concurrency) || concurrency < 1) {
  console.error('--concurrency needs a whole number from 1 up.');
  process.exit(1);
}
let shard;
try {
  shard = shardFrom(args);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const REPORT = `.stats/${reportName(shard)}`;
const named = args.filter(
  (arg, i) => !arg.startsWith('--') && !['--concurrency', '--shard'].includes(args[i - 1]),
);
const wanted = (
  named.length > 0
    ? named
    : readdirSync('tests/browser')
        .filter((f) => f.endsWith('.test.mjs'))
        .map((f) => `tests/browser/${f}`)
)
  .map((f) => relative('.', f).replaceAll('\\', '/'))
  .sort();
const files = shard ? shardFiles(wanted, shard) : wanted;
if (shard) {
  if (files.length === 0) {
    console.error(`Part ${shard.index} of ${shard.total} has no files.`);
    process.exit(1);
  }
  const minutes = files.reduce((sum, file) => sum + expectedSeconds(file), 0) / 60;
  console.log(
    `# Part ${shard.index} of ${shard.total}: ${files.length} of ${wanted.length} files, ` +
      `about ${Math.round(minutes)} minutes one after another in CI`,
  );
}
if (args.includes('--list')) {
  console.log(files.join('\n'));
  process.exit(0);
}

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
function step(command, commandArgs, env = process.env) {
  const { status } = spawnSync(command, commandArgs, {
    stdio: 'inherit',
    env,
    shell: process.platform === 'win32' && command.endsWith('.cmd'),
  });
  return status ?? 1;
}

// The "everyday" builds only for the files that use them.
const EVERYDAY = {
  chrome: ['tests/browser/move-to-store.test.mjs', 'tests/browser/update-window.test.mjs'],
  firefox: ['tests/browser/firefox-update-window.test.mjs'],
};
const everyday = (browser) => EVERYDAY[browser].some((file) => files.includes(file));
if (!args.includes('--no-build')) {
  for (const build of [
    ['wxt', 'build', '-b', 'chrome'],
    ['wxt', 'build', '-b', 'firefox'],
    ...(everyday('chrome') ? [['wxt', 'build', '-b', 'chrome', '--mode', 'everyday']] : []),
    ...(everyday('firefox') ? [['wxt', 'build', '-b', 'firefox', '--mode', 'everyday']] : []),
  ]) {
    if (step(npx, build) !== 0) process.exit(1);
  }
}

mkdirSync('.stats', { recursive: true });
const groups = groupFiles(
  files.map((path) => ({ path, source: readFileSync(path, 'utf8') })),
  concurrency,
);

let failed = false;
const parts = [];
const started = Date.now();
for (const group of groups) {
  const part = REPORT.replace(/xml$/, `${group.name}.xml`);
  parts.push(part);
  console.log(`\n# ${group.files.length} file(s), ${group.concurrency} at once`);
  const status = step(
    process.execPath,
    [
      '--test',
      `--test-concurrency=${group.concurrency}`,
      '--test-reporter=spec',
      '--test-reporter-destination=stdout',
      '--test-reporter=junit',
      `--test-reporter-destination=${part}`,
      ...group.files,
    ],
    { ...process.env, TAB_BAT_NO_BUILD: '1' },
  );
  if (status !== 0) failed = true;
}

// One report: the test suites of each part under one root.
const xml = parts.map((part) => {
  let text = '';
  try {
    text = readFileSync(part, 'utf8');
  } catch {
    // ignore: a run that wrote no report counts nothing; it failed above.
  }
  rmSync(part, { force: true });
  return text;
});
writeFileSync(REPORT, mergeJunit(xml));
console.log(`\n# Browser tests took ${Math.round((Date.now() - started) / 1000)} s.`);
process.exit(failed ? 1 : 0);
