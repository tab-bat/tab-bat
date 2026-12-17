/**
 * What must never leave this machine with a push (see docs/decisions/0019): the
 * maintainers' commits under anything but a noreply address, personal terms, secrets, and
 * files that are local only. Pure rules; `scripts/check-publish.mjs` feeds them with what
 * git would push.
 */

import { inflateRawSync } from 'node:zlib';
import { LICENSE_FILES } from './third-party-licenses.ts';

/** Commit authors and committers allowed by default: GitHub's noreply addresses. */
export const DEFAULT_ALLOWED_AUTHORS = [/@users\.noreply\.github\.com$/i, /^noreply@github\.com$/i];

/** Paths that are local only: samples, logs, databases, builds, profiles, private planning. */
const FORBIDDEN_PATHS: { pattern: RegExp; why: string }[] = [
  { pattern: /^local\/(?!README\.md$)/, why: 'local files (samples, exports, local builds)' },
  { pattern: /^tickets\//, why: 'private planning (see docs/decisions/0019)' },
  { pattern: /(^|\/)\.env(\.|$)(?!example$)/, why: 'environment file with secrets' },
  { pattern: /\.sqlite[^/]*$/, why: 'database' },
  { pattern: /(^|\/)server\/data\//, why: 'server data' },
  { pattern: /^\.(chrome|firefox)-profile/, why: 'test browser profile' },
  { pattern: /^\.browsers\//, why: 'test browsers' },
  { pattern: /^\.output\//, why: 'build output' },
  { pattern: /^website\/(dist|\.astro)\//, why: 'build output of the website' },
  { pattern: /tab-bat-diagnose-[^/]*\.json$/, why: 'diagnostic log' },
  { pattern: /(^|\/)[^/]*tabs?-?outliner[^/]*\.(json|tree)$/i, why: 'Tabs Outliner export' },
  // A file named like a piece of a command line (an empty `console.log(...)` once got in).
  { pattern: /^[^/]*[\s()[\]{}<>"'`;|&$]/, why: 'stray file from a shell command' },
];

/** Why a path must not be pushed, or undefined if it may. */
export function forbiddenPath(path: string): string | undefined {
  const normalized = path.replace(/\\/g, '/');
  return FORBIDDEN_PATHS.find(({ pattern }) => pattern.test(normalized))?.why;
}

/** Whether a commit's author or committer address is allowed. */
export function allowedAuthor(email: string, allowed: readonly RegExp[]): boolean {
  return allowed.some((pattern) => pattern.test(email.trim()));
}

/** The personal terms found in a text: case does not matter, only whole words count. */
export function findTerms(text: string, terms: readonly string[]): string[] {
  const lower = text.toLocaleLowerCase();
  return terms.filter((term) => {
    const needle = term.trim().toLocaleLowerCase();
    if (needle.length < 3) return false;
    let at = lower.indexOf(needle);
    while (at >= 0) {
      const before = lower[at - 1] ?? ' ';
      const after = lower[at + needle.length] ?? ' ';
      if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return true;
      at = lower.indexOf(needle, at + 1);
    }
    return false;
  });
}

/** Patterns of secrets; a fallback when gitleaks is not installed. */
const SECRETS: { pattern: RegExp; what: string }[] = [
  { pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, what: 'private key' },
  // A whole Tab-Bat key: TBK- and many groups of four (examples in docs are shorter).
  { pattern: /\bTBK(?:-[0-9A-Z]{4}){10,}\b/, what: 'Tab-Bat key' },
  // A setup code may carry the access to storage locations; a share code addresses.
  { pattern: /\bTBS1?-[A-Za-z0-9+/=_-]{60,}/, what: 'setup code' },
  { pattern: /\bTBW1-[A-Za-z0-9+/=_-]{60,}/, what: 'share code' },
  { pattern: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/, what: 'GitHub token' },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/, what: 'AWS key' },
  {
    pattern: /\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*["'][^"'\s]{12,}["']/i,
    what: 'password or token in a string',
  },
];

/** Values that are obviously made up (tests, examples), not secrets. */
const PLACEHOLDER = /test|example|wrong|dummy|fake|placeholder|secret|geheim|x{6,}/i;

/** The kinds of secrets found in a text. */
export function findSecrets(text: string): string[] {
  return SECRETS.filter(({ pattern, what }) => {
    const match = pattern.exec(text);
    if (!match) return false;
    // A password or token in a string: not when the value is a made-up one.
    return (
      what !== 'password or token in a string' ||
      !PLACEHOLDER.test(match[0].replace(/^[^:=]*[:=]/, ''))
    );
  }).map(({ what }) => what);
}

/**
 * What never goes into the sources zip for addons.mozilla.org, even if git tracks it: WXT
 * packs what is in the folder, not what git has, and does not read `.gitignore`.
 */
const NEVER_IN_SOURCES = [
  /(^|\/)\.env/,
  /\.sqlite/,
  /^server\//,
  /^website\//,
  /^tickets\//,
  /^local\//,
  /^CLAUDE\.md$/,
  /^\.claude\//,
];

/** The problems of a sources zip: files never to be in it, and files git does not track. */
export function sourcesZipProblems(
  names: readonly string[],
  tracked: ReadonlySet<string>,
): string[] {
  return names.flatMap((name) => {
    if (NEVER_IN_SOURCES.some((pattern) => pattern.test(name))) {
      return [`${name}: never in the sources`];
    }
    if (!tracked.has(name)) return [`${name}: not in git`];
    return [];
  });
}

/**
 * The problems of an extension package: a licence file it must carry is missing, or the text
 * of its THIRD-PARTY-LICENSES.txt (`notices`) lacks one of the licences in `required`.
 */
export function packageZipProblems(
  names: readonly string[],
  notices = '',
  required: readonly { name: string; text: string }[] = [],
): string[] {
  const present = new Set(names);
  return [
    ...LICENSE_FILES.filter((file) => !present.has(file)).map((file) => `${file}: missing`),
    ...required
      .filter(({ text }) => !notices.includes(text.trim()))
      .map(({ name }) => `THIRD-PARTY-LICENSES.txt: without the licence of ${name}`),
  ];
}

/** The file names in a zip, from its central directory (folders left out). */
export function zipEntries(bytes: Uint8Array): string[] {
  return centralDirectory(bytes).map(({ name }) => name);
}

/** The text of a file in a zip, or undefined when it is not there. */
export function zipText(bytes: Uint8Array, name: string): string | undefined {
  const entry = centralDirectory(bytes).find((one) => one.name === name);
  if (!entry) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { at } = entry;
  const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
  const content = bytes.subarray(start, start + entry.size);
  return new TextDecoder().decode(entry.packed ? inflateRawSync(content) : content);
}

/** A file in a zip: where its local header starts, and how its content is kept. */
interface ZipEntry {
  name: string;
  at: number;
  size: number;
  packed: boolean;
}

function centralDirectory(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip file');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) {
      throw new Error('Broken central directory');
    }
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    entries.push({
      name: decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength)),
      at: view.getUint32(at + 42, true),
      size: view.getUint32(at + 20, true),
      packed: view.getUint16(at + 10, true) !== 0,
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries.filter(({ name }) => !name.endsWith('/'));
}

/** Terms from a file or an environment variable: one per line or comma, `#` comments. */
export function parseTerms(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter((line) => line.length > 0);
}

/** One thing the check found. A warning is shown and does not stop the push. */
export interface PublishFinding {
  kind: 'term' | 'secret' | 'author' | 'file';
  /** The commit, and the file with its line where there is one. */
  where: string;
  detail: string;
  warning?: true;
  /**
   * What matched (the personal term, the address): for the eyes of whoever runs the check on
   * their own machine, never for the log of a public repository.
   */
  found?: string;
}

/**
 * Whether the personal terms are checked in this run. Without terms the check has not run,
 * which is an error (`missing`), except where the terms cannot be: a pull request from a
 * fork or from a bot gets no secrets, and the maintainers' terms are not what its author
 * could fix (`skip`, said in the log; the run on the main branch checks them).
 */
export function termsCheck(
  hasTerms: boolean,
  withoutSecrets: boolean,
): 'check' | 'skip' | 'missing' {
  if (hasTerms) return 'check';
  return withoutSecrets ? 'skip' : 'missing';
}

/** The address GitHub itself commits with: a pull request squashed and merged there. */
const GITHUB_COMMITTER = /^noreply@github\.com$/i;

export interface PublishCommit {
  hash: string;
  authorName: string;
  author: string;
  committerName: string;
  committer: string;
  message: string;
}

/**
 * What is wrong with a commit apart from its changes: who made it, and its message.
 *
 * - A personal term in a name, an address or the message is an error wherever the terms are
 *   known. That is what keeps the maintainers' own names and addresses out.
 * - An address that is not a noreply address is an error for the maintainers' own commits.
 *   For a contributor it is their choice (the sign-off names them anyway): a warning in a pull
 *   request from outside (`fromOutside`), and for a commit GitHub itself committed (such a
 *   pull request merged there).
 *
 * The finding does not carry the address or the term in its text: the log of a public
 * repository is public, and would say which of the words in a commit is the personal one.
 */
export function commitFindings(
  commit: PublishCommit,
  terms: readonly string[],
  allowed: readonly RegExp[],
  fromOutside: boolean,
): PublishFinding[] {
  const findings: PublishFinding[] = [];
  const short = commit.hash.slice(0, 7);
  const people = [
    ['author', commit.authorName, commit.author],
    ['committer', commit.committerName, commit.committer],
  ] as const;
  const mergedOnGitHub = GITHUB_COMMITTER.test(commit.committer.trim());
  for (const [role, name, email] of people) {
    for (const found of findTerms(`${name}\n${email}`, terms)) {
      findings.push({
        kind: 'term',
        where: `${short} ${role}`,
        detail: `a personal term matched in the ${role}'s name or address`,
        found,
      });
    }
    if (allowedAuthor(email, allowed)) continue;
    findings.push({
      kind: 'author',
      where: `${short} ${role}`,
      detail: 'the address is not a GitHub noreply address',
      found: email,
      ...(fromOutside || mergedOnGitHub ? { warning: true as const } : {}),
    });
  }
  commit.message.split(/\r?\n/).forEach((line, index) => {
    const where = `${short} message:${index + 1}`;
    for (const found of findTerms(line, terms)) {
      findings.push({ kind: 'term', where, detail: 'a personal term matched', found });
    }
    for (const what of findSecrets(line)) findings.push({ kind: 'secret', where, detail: what });
  });
  return findings;
}

/**
 * Personal terms and secrets in the lines a commit adds (`git show --unified=0`), each with
 * its file and line. A line `+++ b/file` names a file only in a file's header: after the
 * first `@@`, a line starting like that is content (an added line that begins with `++ `).
 */
export function diffFindings(
  hash: string,
  diff: string,
  terms: readonly string[],
): PublishFinding[] {
  const findings: PublishFinding[] = [];
  const short = hash.slice(0, 7);
  let file = '';
  let header = true;
  let at = 0;
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      header = true;
      file = '';
    } else if (line.startsWith('@@')) {
      header = false;
      at = Number(/^@@ -\S+ \+(\d+)/.exec(line)?.[1] ?? 0);
    } else if (header) {
      if (line.startsWith('+++ b/')) file = line.slice('+++ b/'.length);
    } else if (line.startsWith('+')) {
      const where = `${short} ${file}:${at}`;
      const text = line.slice(1);
      for (const found of findTerms(text, terms)) {
        findings.push({ kind: 'term', where, detail: 'a personal term matched', found });
      }
      for (const what of findSecrets(text)) findings.push({ kind: 'secret', where, detail: what });
      at++;
    }
  }
  return findings;
}

/**
 * A finding as a line of the report. `show` adds what matched; the script allows it only on
 * the machine of whoever runs it, never in CI.
 */
export function findingLine(finding: PublishFinding, show = false): string {
  const kind = finding.warning ? 'warning' : finding.kind;
  const found = show && finding.found !== undefined ? ` ("${finding.found}")` : '';
  return `${kind.padEnd(7)} ${finding.where}: ${finding.detail}${found}`;
}
