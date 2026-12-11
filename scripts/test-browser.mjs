// The browser tests (`npm run test:browser`): builds Chrome (also the "everyday" build that
// tests/browser/move-to-store.test.mjs needs) and Firefox, then runs tests/browser/*.test.mjs
// headless, several files at once. Each file starts its own test browsers with their own
// profiles in fresh temp folders, its page servers on free ports, and copies the builds
// before it uses them; no file builds while others run (TAB_BAT_NO_BUILD). The files that
// measure time against a budget run alone afterwards, so that the others' load does not
// count against it. One JUnit report for all of them, `.stats/browser-tests.xml`, for
// scripts/stats.mjs.
//
//   npm run test:browser                          every file, CONCURRENCY at once
//   npm run test:browser -- --concurrency 1       one after another (CI: the default there)
//   npm run test:browser -- --no-build            against the builds in .output/
//   npm run test:browser -- tests/browser/undo.test.mjs   only these files
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

/**
 * Files at once, chosen by measurement on an 8-core Windows machine: one after another 930 s,
 * four at once 415 s, six 380 s (too little more for the load). CI's shared 4-core runners
 * stay at one, as before.
 */
const CONCURRENCY = 4;
/** Files that check a duration against a budget: never next to others. */
const ALONE = [
  'tests/browser/large.test.mjs',
  'tests/browser/move-all-windows.test.mjs',
  'tests/browser/sort-windows.test.mjs',
];
const REPORT = '.stats/browser-tests.xml';

const args = process.argv.slice(2);
const at = args.indexOf('--concurrency');
const concurrency = at >= 0 ? Number(args[at + 1]) : process.env.CI ? 1 : CONCURRENCY;
if (!Number.isInteger(concurrency) || concurrency < 1) {
  console.error('--concurrency needs a whole number from 1 up.');
  process.exit(1);
}
const named = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--concurrency');
const files = (
  named.length > 0
    ? named
    : readdirSync('tests/browser')
        .filter((f) => f.endsWith('.test.mjs'))
        .map((f) => `tests/browser/${f}`)
)
  .map((f) => f.replaceAll('\\', '/'))
  .sort();

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
function step(command, commandArgs, env = process.env) {
  const { status } = spawnSync(command, commandArgs, {
    stdio: 'inherit',
    env,
    shell: process.platform === 'win32' && command.endsWith('.cmd'),
  });
  return status ?? 1;
}

if (!args.includes('--no-build')) {
  for (const build of [
    ['wxt', 'build', '-b', 'chrome'],
    ['wxt', 'build', '-b', 'firefox'],
    ['wxt', 'build', '-b', 'chrome', '--mode', 'everyday'],
  ]) {
    if (step(npx, build) !== 0) process.exit(1);
  }
}

mkdirSync('.stats', { recursive: true });
const groups = [
  { name: 'together', files: files.filter((f) => !ALONE.includes(f)), concurrency },
  { name: 'alone', files: files.filter((f) => ALONE.includes(f)), concurrency: 1 },
].filter((g) => g.files.length > 0);

let failed = false;
const parts = [];
const started = Date.now();
for (const group of groups) {
  const part = `.stats/browser-tests.${group.name}.xml`;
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
const suites = parts.map((part) => {
  let xml = '';
  try {
    xml = readFileSync(part, 'utf8');
  } catch {
    // ignore: a run that wrote no report counts nothing; it failed above.
  }
  rmSync(part, { force: true });
  return /<testsuites>([\s\S]*)<\/testsuites>/.exec(xml)?.[1] ?? '';
});
writeFileSync(
  REPORT,
  `<?xml version="1.0" encoding="utf-8"?>\n<testsuites>${suites.join('')}</testsuites>\n`,
);
console.log(`\n# Browser tests took ${Math.round((Date.now() - started) / 1000)} s.`);
process.exit(failed ? 1 : 0);
