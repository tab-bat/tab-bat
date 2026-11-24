// Checks what a push would publish (docs/decisions/0037): commit authors, personal terms,
// secrets and local-only files, in every commit not yet on a remote (or, without a remote,
// all of HEAD). Fails with a list of findings; nothing leaves the machine before it is empty.
//
//   npm run check:publish                 what the next push would publish
//   npm run check:publish -- --range A..B  a given range of commits
//
// Personal terms (names, addresses, device names, own servers) never go into the repository:
// they come from `local/publish-terms.txt` (one per line, ignored by git) or from the
// variable TAB_BAT_PUBLISH_TERMS (in CI: a secret). Allowed author addresses can be widened
// with TAB_BAT_ALLOWED_AUTHORS (regular expressions, comma separated).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import {
  allowedAuthor,
  DEFAULT_ALLOWED_AUTHORS,
  findSecrets,
  findTerms,
  forbiddenPath,
  parseTerms,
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

const findings = [];
const add = (kind, where, detail) => findings.push({ kind, where, detail });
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
if (!personal) {
  add(
    'term',
    'setup',
    'no personal terms: create local/publish-terms.txt or set TAB_BAT_PUBLISH_TERMS',
  );
}

// Authors, committers and messages.
const log = git('log', '--format=%h%x00%ae%x00%ce%x00%B%x1e', ...commits);
for (const entry of log
  .split('\x1e')
  .map((e) => e.trim())
  .filter(Boolean)) {
  const [hash, author, committer, message] = entry.split('\x00');
  for (const email of new Set([author, committer])) {
    if (!allowedAuthor(email, allowed)) add('author', hash, `address not allowed: ${email}`);
  }
  for (const term of findTerms(message, personal ?? [])) add('term', hash, `message: "${term}"`);
  for (const what of findSecrets(message)) add('secret', hash, `message: ${what}`);
}

// Every path any of these commits touches.
const paths = new Set(
  git('log', '--name-only', '--format=', ...commits)
    .split('\n')
    .filter(Boolean),
);
for (const path of paths) {
  const why = forbiddenPath(path);
  if (why) add('file', path, why);
}

// Added lines, commit by commit.
for (const hash of list) {
  const diff = git('show', '--format=', '--unified=0', '--no-color', '--text', hash);
  let file = '';
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) file = line.slice(6);
    if (!line.startsWith('+') || line.startsWith('+++ ')) continue;
    const text = line.slice(1);
    for (const term of findTerms(text, personal ?? []))
      add('term', `${hash.slice(0, 7)} ${file}`, `"${term}"`);
    for (const what of findSecrets(text)) add('secret', `${hash.slice(0, 7)} ${file}`, what);
  }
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
    add('secret', 'gitleaks', 'gitleaks found something (see above)');
  }
} catch {
  console.log('gitleaks is not installed: only the built-in patterns were used for secrets.');
}

const unique = [...new Map(findings.map((f) => [`${f.kind}|${f.where}|${f.detail}`, f])).values()];
console.log(`${list.length} commits, ${paths.size} paths checked.`);
if (unique.length === 0) {
  console.log('Nothing found: ready to publish.');
  process.exit(0);
}
const shown = unique.slice(0, 200);
for (const { kind, where, detail } of shown) console.log(`${kind.padEnd(6)} ${where}: ${detail}`);
if (unique.length > shown.length) console.log(`… and ${unique.length - shown.length} more.`);
console.log(`\n${unique.length} findings: do not publish.`);
process.exit(1);
