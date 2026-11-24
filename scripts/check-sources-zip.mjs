/**
 * Checks the sources zip for addons.mozilla.org: only files from git, nothing local.
 * Fails on any file git does not track, and on databases, `.env`, the server, the tickets.
 * The rules are in `src/lib/publish-check.ts` (`sourcesZipProblems`), with their tests.
 *
 *   node scripts/check-sources-zip.mjs [path/to/…-sources.zip]
 *
 * Without a path it checks the newest sources zip in `.output/`.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { sourcesZipProblems, zipEntries } from '../src/lib/publish-check.ts';

function newestSourcesZip() {
  const zips = readdirSync('.output')
    .filter((name) => name.endsWith('-sources.zip'))
    .map((name) => join('.output', name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (zips.length === 0) throw new Error('No sources zip in .output/');
  return zips[0];
}

const zip = process.argv[2] ?? newestSourcesZip();
const tracked = new Set(
  execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean),
);
const problems = sourcesZipProblems(zipEntries(readFileSync(zip)), tracked);
if (problems.length > 0) {
  console.error(`Sources zip ${zip} carries files it must not:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Sources zip ${zip}: only files from git.`);
