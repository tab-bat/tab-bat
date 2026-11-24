/**
 * Checks the sources zip for addons.mozilla.org: only files from git, nothing local.
 * Fails on any file git does not track, and on databases, `.env`, the server, the tickets.
 *
 *   node scripts/check-sources-zip.mjs [path/to/…-sources.zip]
 *
 * Without a path it checks the newest sources zip in `.output/`.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FORBIDDEN = [
  /(^|\/)\.env/,
  /\.sqlite/,
  /^server\//,
  /^tickets\//,
  /^local\//,
  /^CLAUDE\.md$/,
  /^\.claude\//,
];

function newestSourcesZip() {
  const zips = readdirSync('.output')
    .filter((name) => name.endsWith('-sources.zip'))
    .map((name) => join('.output', name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (zips.length === 0) throw new Error('No sources zip in .output/');
  return zips[0];
}

/** The file names in a zip, from its central directory. */
export function zipEntries(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip file');
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const names = [];
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error('Broken central directory');
    const nameLength = buffer.readUInt16LE(at + 28);
    const extraLength = buffer.readUInt16LE(at + 30);
    const commentLength = buffer.readUInt16LE(at + 32);
    names.push(buffer.toString('utf8', at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
  }
  return names.filter((name) => !name.endsWith('/'));
}

const zip = process.argv[2] ?? newestSourcesZip();
const tracked = new Set(
  execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean),
);
const problems = zipEntries(readFileSync(zip)).flatMap((name) => {
  if (FORBIDDEN.some((pattern) => pattern.test(name))) return [`${name}: never in the sources`];
  if (!tracked.has(name)) return [`${name}: not in git`];
  return [];
});
if (problems.length > 0) {
  console.error(`Sources zip ${zip} carries files it must not:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Sources zip ${zip}: only files from git.`);
