// Writes the extension's texts the website shows (docs/PRIVACY.md, docs/PRIVACY.de.md, and the
// news of src/lib/i18n/messages/news.ts) into the website's sources, from one commit of this
// repository. The list and the rules are in src/lib/website-texts.ts, with their tests; this
// script only reads, runs news.ts and writes.
// Writes the extension's texts the website shows (docs/PRIVACY.md, docs/PRIVACY.de.md) into
// the website's sources, from one commit of this repository, and the statistics
// (docs/stats/history.json), checked and worked out for the page (websiteStats), always from
// the working tree. The lists and the rules are in src/lib/website-texts.ts and
// src/lib/stats.ts, with their tests; this script only reads and writes.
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
import {
  textsRef,
  WEBSITE_NEWS,
  WEBSITE_TEXTS,
  websiteMarkdown,
  websiteNews,
} from '../../src/lib/website-texts.ts';
import { newsMessages } from './news-messages.mjs';
import { parseHistory } from '../../src/lib/stats.ts';
import { parseHistory, websiteStats } from '../../src/lib/stats.ts';
import {
  textsRef,
  WEBSITE_STATS,
  WEBSITE_TEXTS,
  websiteMarkdown,
} from '../../src/lib/website-texts.ts';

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

/** A file of the extension as it is at the commit, or in the working tree. */
const read = (source) =>
  commit === undefined
    ? readFileSync(path.join(repo, source), 'utf8')
    : git('show', `${commit}:${source}`);

/** Writes a file into the website's sources; it must be ignored by git there. */
function write(target, content) {
  const file = path.join(site, target);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
/** Fails unless git ignores a file the script writes, so that a copy never gets committed. */
function mustBeIgnored(target) {
  try {
    git('check-ignore', '--quiet', '--no-index', `website/${target}`);
  } catch {
    console.error(`texts: website/${target} is not ignored by git (website/.gitignore).`);
    process.exit(1);
  }
}

for (const text of WEBSITE_TEXTS) {
  write(text.target, websiteMarkdown(text, read(text.source), { label, linkRef }));
}
const news = websiteNews(
  await newsMessages(read(WEBSITE_NEWS.source)),
  `${WEBSITE_NEWS.source} from ${label}`,
);
write(WEBSITE_NEWS.target, `${JSON.stringify(news, null, 2)}\n`);
console.log(`texts: ${WEBSITE_TEXTS.length + 1} texts of the extension from ${label}`);
}

for (const text of WEBSITE_TEXTS) {
  const markdown =
    commit === undefined
      ? readFileSync(path.join(repo, text.source), 'utf8')
      : git('show', `${commit}:${text.source}`);
  const target = path.join(site, text.target);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, websiteMarkdown(text, markdown, { label, linkRef }));
  mustBeIgnored(text.target);
}
console.log(`texts: ${WEBSITE_TEXTS.length} texts of the extension from ${label}`);

// The statistics: a history that does not read is a failed build, not an empty page.
const history = parseHistory(readFileSync(path.join(repo, WEBSITE_STATS.source), 'utf8'));
const statsTarget = path.join(site, WEBSITE_STATS.target);
mkdirSync(path.dirname(statsTarget), { recursive: true });
writeFileSync(statsTarget, `${JSON.stringify(websiteStats(history), null, 2)}\n`);
mustBeIgnored(WEBSITE_STATS.target);
console.log(`texts: statistics of ${history.releases.length} releases from the working tree`);
