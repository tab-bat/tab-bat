/**
 * Prints the notes of a GitHub release: the section of CHANGELOG.md for the version of a tag.
 * Fails when the tag is not `v<version>` of package.json, or the changelog has no section
 * for that version. The logic is in `src/lib/release-notes.ts`, with its tests.
 *
 *   node scripts/release-notes.mjs v1.0.0 > notes.md
 */
import { readFileSync } from 'node:fs';
import { releaseNotes, tagVersion } from '../src/lib/release-notes.ts';

const tag = process.argv[2] ?? '';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
if (tagVersion(tag) !== version) {
  console.error(`The tag "${tag}" is not the version of package.json (v${version}).`);
  process.exit(1);
}
const notes = releaseNotes(readFileSync('CHANGELOG.md', 'utf8'), version);
if (notes === undefined) {
  console.error(`CHANGELOG.md has no section for ${version}.`);
  process.exit(1);
}
console.log(notes);
