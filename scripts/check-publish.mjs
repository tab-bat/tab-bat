// Checks what a push would publish (docs/decisions/0037): commit authors, personal terms,
// secrets and local-only files, in every commit not yet on a remote (or, without a remote,
// all of HEAD). Fails with a list of findings; nothing leaves the machine before it is empty.
//
//   npm run check:publish                 what the next push would publish
//   npm run check:publish -- --range A..B  a given range of commits
//   npm run check:publish -- --show        also print the term or address that matched
//
// Personal terms (names, addresses, device names, own servers) never go into the repository:
// they come from `local/publish-terms.txt` (one per line, ignored by git) or from the
// variable TAB_BAT_PUBLISH_TERMS (in CI: a secret). Allowed author addresses can be widened
// with TAB_BAT_ALLOWED_AUTHORS (regular expressions, comma separated).
//
// The report says where something matched (commit, file and line), not what: in CI the log is
// as public as the repository, and would name the personal one among the words of a commit.
// `--show` prints it, on your own machine only.
//
// A pull request from a fork or from a bot gets no secrets, so the terms cannot be there: the
// workflow says so with TAB_BAT_WITHOUT_SECRETS=true, and the terms are then skipped with a
// notice instead of failing a check the contributor cannot fix. Everything else is checked;
// an author address that is not a noreply address is a warning there (docs/decisions/0107).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import {
  commitFindings,
  DEFAULT_ALLOWED_AUTHORS,
  diffFindings,
  findingLine,
  forbiddenPath,
  parseTerms,
  termsCheck,
} from '../src/lib/publish-check.ts';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 });

function range() {
  const at = process.argv.indexOf('--range');
  if (at >= 0 && process.argv[at + 1]) return process.argv[at + 1].split(' ');
  const remotes = git('remote').trim();
  return remotes ? ['HEAD', '--not', '--remotes'] : ['HEAD'];
}

function terms() {
  const fromEnv = process.env.TAB_BAT_PUBLISH_TERMS;
  if (fromEnv) return parseTerms(fromEnv);
  const file = 'local/publish-terms.txt';
  if (existsSync(file)) return parseTerms(readFileSync(file, 'utf8'));
  return undefined;
}

const inCi = Boolean(process.env.CI);
const onGitHub = Boolean(process.env.GITHUB_ACTIONS);
const withoutSecrets = process.env.TAB_BAT_WITHOUT_SECRETS === 'true';
// What matched is shown on request, and never where the log is public.
const show = process.argv.includes('--show') && !inCi;
if (process.argv.includes('--show') && inCi) console.log('--show is ignored in CI.');

/** A line of the log, and a mark on the run's page where GitHub shows them. */
function note(level, text) {
  console.log(onGitHub ? `::${level}::${text}` : text);
}

const findings = [];
const commits = range();
const list = git('rev-list', ...commits)
  .trim()
  .split('\n')
  .filter(Boolean);
if (list.length === 0) {
  console.log('Nothing to publish.');
  process.exit(0);
}

const allowed = process.env.TAB_BAT_ALLOWED_AUTHORS
  ? process.env.TAB_BAT_ALLOWED_AUTHORS.split(',').map((p) => new RegExp(p.trim(), 'i'))
  : DEFAULT_ALLOWED_AUTHORS;
const personal = terms();
const checkTerms = termsCheck(personal !== undefined && personal.length > 0, withoutSecrets);
if (checkTerms === 'missing') {
  findings.push({
    kind: 'term',
    where: 'setup',
    detail: 'no personal terms: create local/publish-terms.txt or set TAB_BAT_PUBLISH_TERMS',
  });
} else if (checkTerms === 'skip') {
  note(
    'notice',
    'Personal terms were not checked: a pull request from a fork or a bot gets no secrets. ' +
      'Secrets, files and authors are checked; the terms are checked on the main branch.',
  );
}

// Authors, committers and messages.
const log = git('log', '--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B%x1e', ...commits);
for (const entry of log
  .split('\x1e')
  .map((e) => e.trim())
  .filter(Boolean)) {
  const [hash, authorName, author, committerName, committer, message] = entry.split('\x00');
  findings.push(
    ...commitFindings(
      { hash, authorName, author, committerName, committer, message: message ?? '' },
      personal ?? [],
      allowed,
      withoutSecrets,
    ),
  );
}

// Every path any of these commits touches.
const paths = new Set(
  git('log', '--name-only', '--format=', ...commits)
    .split('\n')
    .filter(Boolean),
);
for (const path of paths) {
  const why = forbiddenPath(path);
  if (why) findings.push({ kind: 'file', where: path, detail: why });
}

// Added lines, commit by commit.
for (const hash of list) {
  const diff = git('show', '--format=', '--unified=0', '--no-color', '--text', hash);
  findings.push(...diffFindings(hash, diff, personal ?? []));
}

// gitleaks, when installed, looks further.
try {
  execFileSync('gitleaks', ['version'], { stdio: 'ignore' });
  try {
    execFileSync(
      'gitleaks',
      ['git', '--no-banner', '--redact', `--log-opts=${commits.join(' ')}`],
      {
        stdio: 'inherit',
      },
    );
  } catch {
    findings.push({
      kind: 'secret',
      where: 'gitleaks',
      detail: 'gitleaks found something (see above)',
    });
  }
} catch {
  console.log('gitleaks is not installed: only the built-in patterns were used for secrets.');
}

// One line per place: two terms in the same line are one finding, unless they are shown.
const unique = [...new Map(findings.map((f) => [findingLine(f, show), f])).values()];
const warnings = unique.filter((f) => f.warning);
const errors = unique.filter((f) => !f.warning);
console.log(`${list.length} commits, ${paths.size} paths checked.`);
for (const finding of warnings.slice(0, 50)) note('warning', findingLine(finding, show));
if (warnings.some((f) => f.kind === 'author')) {
  console.log(
    'An address in a commit stays public. To keep yours private, commit with your GitHub ' +
      'noreply address (CONTRIBUTING.md, "Licence of contributions").',
  );
}
if (errors.length === 0) {
  console.log('Nothing found: ready to publish.');
  process.exit(0);
}
const shown = errors.slice(0, 200);
for (const finding of shown) console.log(findingLine(finding, show));
if (errors.length > shown.length) console.log(`… and ${errors.length - shown.length} more.`);
if (!show && errors.some((f) => f.found !== undefined)) {
  console.log(
    inCi
      ? 'What matched is not printed here. Run `npm run check:publish -- --show` on your machine.'
      : 'Run again with `-- --show` to see what matched.',
  );
}
console.log(`\n${errors.length} findings: do not publish.`);
process.exit(1);
