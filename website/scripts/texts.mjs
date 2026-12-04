// Writes the extension's texts the website shows (docs/PRIVACY.md, docs/PRIVACY.de.md) into
// the website's sources, from one commit of this repository. The list and the rules are in
// src/lib/website-texts.ts, with their tests; this script only reads and writes.
//
//   npm run texts                      the working tree as it is (local builds, CI)
//   TEXTS_FROM=release npm run texts   the newest release tag v* (production)
//   TEXTS_FROM=HEAD npm run texts      the commit checked out (QA: the branch's own texts)
//
// The files it writes are ignored by git; it fails when one of them is not, so that a copy
// never gets committed and goes stale. Docker builds do not run it: the image has no git,
// so the deploy workflow runs it before `docker build`.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { textsRef, WEBSITE_TEXTS, websiteMarkdown } from '../../src/lib/website-texts.ts';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(site, '..');

const git = (...args) =>
  execFileSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
  });

const from = process.env.TEXTS_FROM;
const release = from?.trim() === 'release';
const tags = release ? git('tag', '--list', 'v*').split('\n') : [];
const ref = textsRef(from, tags);
const commit =
  ref === undefined ? undefined : git('rev-parse', '--verify', `${ref}^{commit}`).trim();
// Links into the repository point to the tag, or to the commit of a branch, so that they show
// the text the page shows; for the working tree to main.
const linkRef = ref === undefined ? 'main' : release ? ref : commit;
const label = ref === undefined ? 'the working tree' : `${ref} (${commit.slice(0, 10)})`;

for (const text of WEBSITE_TEXTS) {
  const markdown =
    commit === undefined
      ? readFileSync(path.join(repo, text.source), 'utf8')
      : git('show', `${commit}:${text.source}`);
  const target = path.join(site, text.target);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, websiteMarkdown(text, markdown, { label, linkRef }));
  try {
    git('check-ignore', '--quiet', '--no-index', `website/${text.target}`);
  } catch {
    console.error(`texts: website/${text.target} is not ignored by git (website/.gitignore).`);
    process.exit(1);
  }
}
console.log(`texts: ${WEBSITE_TEXTS.length} texts of the extension from ${label}`);
