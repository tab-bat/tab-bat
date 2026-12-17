/**
 * Checks an extension package for the stores: it carries LICENSE, NOTICE and
 * THIRD-PARTY-LICENSES.txt (written by the build, see wxt.config.ts), the last with the
 * licences of what was copied into Tab-Bat's own files (`COPIED`). The rule is in
 * `src/lib/publish-check.ts` (`packageZipProblems`), with its tests.
 *
 *   node scripts/check-package-zip.mjs chrome|firefox
 *
 * It checks the newest `…-<browser>.zip` in `.output/`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { packageZipProblems, zipEntries, zipText } from '../src/lib/publish-check.ts';
import { COPIED } from '../src/lib/third-party-licenses.ts';

const browser = process.argv[2];
if (browser !== 'chrome' && browser !== 'firefox') {
  console.error('Usage: node scripts/check-package-zip.mjs chrome|firefox');
  process.exit(2);
}
const zips = readdirSync('.output')
  .filter((name) => name.endsWith(`-${browser}.zip`))
  .map((name) => join('.output', name))
  .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
const zip = zips[0];
if (zip === undefined) {
  console.error(`No ${browser} package in .output/`);
  process.exit(1);
}
const bytes = readFileSync(zip);
const problems = packageZipProblems(
  zipEntries(bytes),
  zipText(bytes, 'THIRD-PARTY-LICENSES.txt'),
  COPIED.map(({ name, file }) => ({ name, text: readFileSync(file, 'utf8') })),
);
if (problems.length > 0) {
  console.error(`Package ${zip} lacks licences:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Package ${zip}: licence files present.`);
