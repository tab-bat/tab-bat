// The project's statistics in one JSON file: tests per kind, coverage, guards, code per area
// and project numbers (docs/RELEASING.md, step 3; the website's page "Statistics"). The
// counting rules are in src/lib/stats.ts, with their tests; this script only reads what the
// checks that already ran left behind, and the repository itself.
//
//   node scripts/stats.mjs              this checkout's numbers into .stats/stats.json
//   node scripts/stats.mjs --release    also this version's entry in docs/stats/history.json
//                                       and the line of key numbers in the README
//
//   --root <dir>       the numbers of another checkout (scripts/stats-backfill.mjs)
//   --out <file>       where the snapshot goes (default .stats/stats.json under --root)
//   --history <file>   put the snapshot into this history, as its version's one entry
//   --readme <file>    write the line of key numbers into this README
//   --allow-missing    with --release: write even with a report missing
//   --build-sizes <file>  only the sizes of the builds in .output/, into <file> (for CI)
//   --no-issues        do not ask GitHub for the issues per milestone
//
// The reports it reads, relative to the checkout, and what writes them:
//
//   coverage/coverage-final.json, .stats/vitest.json      npm run coverage
//   server/coverage/lcov.info, server/coverage/junit.xml  npm test in server/
//   .stats/browser-tests.xml                              npm run test:browser
//   .stats/browser-tests.part-1-of-2.xml, …-2-of-2.xml    its parts (--shard, as in CI): all or none
//   .stats/mutate.json                                    npm run mutate -- --report .stats/mutate.json
//   .output/chrome-mv3, .output/firefox-mv3               npm run build
//   .stats/build.json (when there is no build)            node scripts/stats.mjs --build-sizes .stats/build.json
//
// A report that is not there, or covers only some of the test files, gives a missing number
// (null), never a guess. Each report's age is printed: a report older than the code it counts
// counts something else. The issues done per milestone come from GitHub's API (with
// GITHUB_TOKEN when it is set); without an answer they are missing too.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromIstanbul, fromLcov } from '../src/lib/coverage-check.ts';
import { parseGuards } from '../src/lib/mutate-check.ts';
import {
  browserTestFiles,
  caughtGuards,
  codeStats,
  countLines,
  coversAll,
  coverageTotals,
  decisionCount,
  filesBelowMark,
  guardTotal,
  isCode,
  junitCounts,
  junitTotal,
  fixedOutsideMilestone,
  milestoneIssues,
  releaseIssueCount,
  parseBuildSizes,
  parseHistory,
  pitfallCount,
  readmeLine,
  releaseCount,
  STATS_FORMAT,
  vitestCounts,
  withReadmeLine,
  withRelease,
} from '../src/lib/stats.ts';
import { mergeJunit, reportName, wholeReport } from '../src/lib/browser-tests.ts';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
function option(name) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

const root = path.resolve(option('--root') ?? here);
const release = flag('--release');
const out = path.resolve(root, option('--out') ?? '.stats/stats.json');
const historyFile =
  option('--history') ?? (release ? path.join(here, 'docs/stats/history.json') : undefined);
const readmeFile = option('--readme') ?? (release ? path.join(here, 'README.md') : undefined);

const git = (...command) =>
  execFileSync('git', ['-C', root, ...command], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 256 * 1024 * 1024,
  });

const at = (file) => path.join(root, file);

/** The text of a report, or undefined when it is not there; says how old it is. */
const missing = [];
function report(file) {
  if (!existsSync(at(file))) {
    console.log(`  ${file}: not there`);
    missing.push(file);
    return undefined;
  }
  const minutes = Math.round((Date.now() - statSync(at(file)).mtimeMs) / 60_000);
  console.log(
    `  ${file}: ${minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} h`} old`,
  );
  return readFileSync(at(file), 'utf8');
}

function json(file) {
  const text = report(file);
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    // ignore: a report that does not parse counts as not there; its numbers are missing.
    console.log(`  ${file}: not valid JSON`);
    missing.push(file);
    return undefined;
  }
}

/** The bytes of all files below a folder, or null when it is not there. */
function folderBytes(folder) {
  if (!existsSync(at(folder))) {
    console.log(`  ${folder}: not there`);
    return null;
  }
  let bytes = 0;
  for (const entry of readdirSync(at(folder), { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) bytes += statSync(path.join(entry.parentPath, entry.name)).size;
  }
  const minutes = Math.round((Date.now() - statSync(at(folder)).mtimeMs) / 60_000);
  console.log(
    `  ${folder}: built ${minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} h`} ago`,
  );
  return bytes;
}

/** The issues of the version milestones, page by page; undefined without an answer. */
async function fetchMilestoneIssues() {
  const repository = process.env.GITHUB_REPOSITORY || 'tab-bat/tab-bat';
  const api = process.env.GITHUB_API_URL || 'https://api.github.com';
  const headers = { accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const pages = [];
  try {
    for (let page = 1; page <= 50; page++) {
      const url = `${api}/repos/${repository}/issues?state=all&per_page=100&page=${page}`;
      const response = await fetch(url, { headers });
      if (!response.ok) {
        console.log(`  issues: GitHub answered ${response.status}`);
        return undefined;
      }
      const body = await response.json();
      pages.push(body);
      if (!Array.isArray(body) || body.length < 100) return milestoneIssues(pages);
    }
    console.log('  issues: more than 50 pages, left out');
    return undefined;
  } catch (error) {
    console.log(`  issues: no answer from GitHub (${error.message})`);
    return undefined;
  }
}

/** The sizes of the builds in .output/ (`npm run build`), null for one that is not there. */
function buildSizes() {
  const firefox = ['.output/firefox-mv3', '.output/firefox-mv2'].find((folder) =>
    existsSync(at(folder)),
  );
  return {
    chrome: folderBytes('.output/chrome-mv3'),
    firefox: folderBytes(firefox ?? '.output/firefox-mv3'),
  };
}

// Only the sizes of the builds, into a small file, for CI: the job that counts has no build.
const buildSizesFile = option('--build-sizes');
if (buildSizesFile !== undefined) {
  const target = path.resolve(root, buildSizesFile);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(
    target,
    `${JSON.stringify(buildSizes())}
`,
  );
  process.exit(0);
}

console.log(`Statistics of ${root}`);
const files = git('ls-files', '-z').split('\0').filter(Boolean);
const version = JSON.parse(readFileSync(at('package.json'), 'utf8')).version;
const [commit, commitDay] = git('log', '-1', '--format=%H%n%cs').trim().split('\n');
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

// Tests
const testFiles = files.filter((file) => /^(src|eslint-rules)\/.*\.test\.(ts|js)$/.test(file));
const vitest = vitestCounts(json('.stats/vitest.json') ?? null, testFiles);
const browserFiles = browserTestFiles(files);
// The whole run's report, or the parts CI ran in several jobs: with one missing, no number.
const reports = existsSync(at('.stats')) ? readdirSync(at('.stats')) : [];
const browserXml = (wholeReport(reports) ?? [reportName()]).map((name) => report(`.stats/${name}`));
const browserCounts = junitCounts(mergeJunit(browserXml.map((xml) => xml ?? '')));
const serverXml = report('server/coverage/junit.xml');
const serverFiles = files.filter((file) => /^server\/test\/.*\.test\.ts$/.test(file));
const tests = {
  unit: vitest.unit,
  component: vitest.component,
  browserChrome: junitTotal(browserCounts, browserFiles.chrome),
  browserFirefox: junitTotal(browserCounts, browserFiles.firefox),
  server: junitTotal(junitCounts(serverXml ?? ''), serverFiles),
};

// Coverage
const istanbul = json('coverage/coverage-final.json');
const extensionFiles = istanbul === undefined ? new Map() : fromIstanbul(istanbul, root);
const lcov = report('server/coverage/lcov.info');
const serverCoverage = lcov === undefined ? new Map() : fromLcov(lcov, 'server/');
const present = files.filter((file) => existsSync(at(file)));
const clientFiles = present.filter((file) => !file.startsWith('server/'));
const serverSources = present.filter((file) => file.startsWith('server/'));
if (extensionFiles.size > 0 && !coversAll(extensionFiles, clientFiles))
  missing.push("the extension's coverage (its report has only some files: npm run coverage)");
if (serverCoverage.size > 0 && !coversAll(serverCoverage, serverSources))
  missing.push("the server's coverage (its report has only some files: npm test in server/)");
const coverage = {
  extension: coverageTotals(extensionFiles, clientFiles),
  server: coverageTotals(serverCoverage, serverSources),
  filesBelowMark:
    coversAll(extensionFiles, clientFiles) && coversAll(serverCoverage, serverSources)
      ? filesBelowMark(new Map([...extensionFiles, ...serverCoverage]))
      : null,
};

// Guards
const guardsText = report('scripts/guards.json');
let guardIds = [];
try {
  guardIds = guardsText === undefined ? [] : parseGuards(guardsText).map((guard) => guard.id);
} catch {
  // ignore: guardTotal below says missing for a list that does not parse.
}
const guards = {
  total: guardTotal(guardsText),
  caught: caughtGuards(json('.stats/mutate.json') ?? null, guardIds),
};

// Code
const code = codeStats(
  files.filter(isCode).flatMap((file) => {
    // A file git knows but the checkout does not have (deleted, not committed yet) is left out.
    if (!existsSync(at(file))) return [];
    return [{ path: file, lines: countLines(readFileSync(at(file), 'utf8')) }];
  }),
);

// Project
const decisions = existsSync(at('docs/decisions'))
  ? decisionCount(readdirSync(at('docs/decisions')))
  : null;
const pitfallsText = report('docs/PITFALLS.md');
const issues = flag('--no-issues') ? undefined : await fetchMilestoneIssues();
// The builds here, or else the sizes CI measured where they were built (--build-sizes).
let build = buildSizes();
if (build.chrome === null && build.firefox === null) {
  build = parseBuildSizes(json('.stats/build.json') ?? null);
}
if (build.chrome === null) missing.push('the Chrome build');
if (build.firefox === null) missing.push('the Firefox build');
const project = {
  decisions,
  pitfalls: pitfallsText === undefined ? null : pitfallCount(pitfallsText),
  releases: releaseCount(git('tag', '--list', 'v*').split('\n'), version),
  issues: issues === undefined ? null : releaseIssueCount(issues, version),
  build,
};
if (issues === undefined) missing.push('issues per milestone');
// A release's issues are counted by its milestone: name those its commits close outside it
// (a review finding without a milestone, say), to be put into the milestone and counted.
if (release && issues !== undefined) {
  let since = '';
  try {
    since = git('describe', '--tags', '--abbrev=0', '--match', 'v*').trim();
  } catch {
    // ignore: no release tag yet: every commit is the release's.
  }
  const messages = git('log', '--format=%B', ...(since ? [`${since}..HEAD`] : []));
  const outside = fixedOutsideMilestone(messages, issues, version);
  if (outside.length > 0) {
    console.log(
      `  issues fixed outside milestone ${version}: ${outside.map((n) => `#${n}`).join(', ')}` +
        ' (put them into the milestone and run this again, or they are not counted)',
    );
  }
}

const snapshot = {
  format: STATS_FORMAT,
  version,
  date: release ? today : commitDay,
  commit: release ? null : commit,
  tests,
  coverage,
  guards,
  code,
  project,
};

mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(snapshot, null, 2)}\n`);
console.log(`Written: ${path.relative(process.cwd(), out) || out}`);

if (release && missing.length > 0 && !flag('--allow-missing')) {
  console.error(
    `Missing for the release: ${missing.join(', ')}. Run the checks that write them ` +
      '(docs/RELEASING.md, step 3), or add --allow-missing to record them as missing.',
  );
  process.exit(1);
}

/** Formats a file of the repository as `npm run format` would, when Prettier is there. */
async function formatted(file, text) {
  try {
    const prettier = await import('prettier');
    const options = (await prettier.resolveConfig(file)) ?? {};
    return await prettier.format(text, { ...options, filepath: file });
  } catch {
    // ignore: without Prettier the text stays as written; format:check names the file.
    return text;
  }
}

if (historyFile !== undefined) {
  // A release's own entry names no commit: the release commit is the one that adds it. An
  // entry made later from a tag names the tag's commit.
  const history = existsSync(historyFile)
    ? parseHistory(readFileSync(historyFile, 'utf8'))
    : { format: STATS_FORMAT, releases: [] };
  const next = withRelease(history, snapshot);
  mkdirSync(path.dirname(historyFile), { recursive: true });
  writeFileSync(historyFile, await formatted(historyFile, `${JSON.stringify(next, null, 2)}\n`));
  console.log(`${version} written into ${path.relative(process.cwd(), historyFile)}`);
}

if (readmeFile !== undefined) {
  const readme = readFileSync(readmeFile, 'utf8');
  writeFileSync(
    readmeFile,
    await formatted(readmeFile, withReadmeLine(readme, readmeLine(snapshot))),
  );
  console.log(`Key numbers of ${version} written into ${path.relative(process.cwd(), readmeFile)}`);
}
