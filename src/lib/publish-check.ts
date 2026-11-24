/**
 * What must never leave this machine with a push (see docs/decisions/0037): commits by
 * anyone but the noreply addresses, personal terms, secrets, and files that are local only.
 * Pure rules; `scripts/check-publish.mjs` feeds them with what git would push.
 */

/** Commit authors and committers allowed by default: GitHub's noreply addresses. */
export const DEFAULT_ALLOWED_AUTHORS = [/@users\.noreply\.github\.com$/i, /^noreply@github\.com$/i];

/** Paths that are local only: samples, logs, databases, builds, profiles, private planning. */
const FORBIDDEN_PATHS: { pattern: RegExp; why: string }[] = [
  { pattern: /^local\/(?!README\.md$)/, why: 'local files (samples, exports, local builds)' },
  { pattern: /^tickets\//, why: 'private planning (see docs/decisions/0036)' },
  { pattern: /(^|\/)\.env(\.|$)(?!example$)/, why: 'environment file with secrets' },
  { pattern: /\.sqlite[^/]*$/, why: 'database' },
  { pattern: /(^|\/)server\/data\//, why: 'server data' },
  { pattern: /^\.(chrome|firefox)-profile/, why: 'test browser profile' },
  { pattern: /^\.browsers\//, why: 'test browsers' },
  { pattern: /^\.output\//, why: 'build output' },
  { pattern: /tab-bat-diagnose-[^/]*\.json$/, why: 'diagnostic log' },
  { pattern: /(^|\/)[^/]*tabs?-?outliner[^/]*\.(json|tree)$/i, why: 'Tabs Outliner export' },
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

/** Terms from a file or an environment variable: one per line or comma, `#` comments. */
export function parseTerms(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter((line) => line.length > 0);
}
